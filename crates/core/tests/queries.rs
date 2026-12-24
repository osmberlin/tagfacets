//! Every query on random data must equal plain counting over the objects.

mod support;

use std::collections::{BTreeMap, BTreeSet};

use support::{Object, Rng, random_objects, write_pbf};
use tagfacets_core::index::{Index, PerType};
use tagfacets_core::query::{self, Bucket};
use tagfacets_core::{Filter, Matcher, ObjectType, build, items};
use tempfile::TempDir;

const TIMESTAMP: u64 = 1_790_000_000;

fn index_of(objects: &[Object], per_block: usize) -> (TempDir, Index) {
    let dir = tempfile::tempdir().unwrap();
    let (pbf, out) = (
        dir.path().join("in.osm.pbf"),
        dir.path().join("out.tagfacets"),
    );
    write_pbf(&pbf, TIMESTAMP, objects.chunks(per_block));
    build::build(&pbf, &out, "test", |_| {}).unwrap();
    let index = Index::open(&out).unwrap();
    (dir, index)
}

fn matches(object: &Object, filter: &Filter) -> bool {
    let value = object.tags.get(&filter.key);
    match &filter.matcher {
        Matcher::Exists => value.is_some(),
        Matcher::Missing => value.is_none(),
        Matcher::In(list) => value.is_some_and(|v| list.contains(v)),
        Matcher::NotIn(list) => value.is_some_and(|v| !list.contains(v)),
        Matcher::Contains(text) => {
            value.is_some_and(|v| v.to_lowercase().contains(&text.to_lowercase()))
        }
        Matcher::HasItem(item) => value.is_some_and(|v| items::ItemFinder::new(item).is_in(v)),
    }
}

fn select<'o>(objects: &'o [Object], types: &[ObjectType], filters: &[Filter]) -> Vec<&'o Object> {
    let of_type = |o: &&Object| types.is_empty() || types.contains(&o.kind);
    let tagged = objects
        .iter()
        .filter(|o| !o.tags.is_empty())
        .filter(of_type);
    tagged
        .filter(|o| filters.iter().all(|f| matches(o, f)))
        .collect()
}

/// Count by a label and sort like the index does: by count, then by total count, then by name.
fn ranking<'a>(
    labels: impl Iterator<Item = &'a str>,
    overall: &BTreeMap<&str, u64>,
) -> Vec<(String, u64)> {
    let mut counts: BTreeMap<&str, u64> = BTreeMap::new();
    labels.for_each(|label| *counts.entry(label).or_default() += 1);
    let mut list: Vec<_> = counts.into_iter().collect();
    list.sort_by_key(|&(label, n)| {
        (
            std::cmp::Reverse(n),
            std::cmp::Reverse(overall[label]),
            label,
        )
    });
    list.into_iter()
        .map(|(label, n)| (label.to_owned(), n))
        .collect()
}

fn overall<'a>(labels: impl Iterator<Item = &'a str>) -> BTreeMap<&'a str, u64> {
    labels.fold(BTreeMap::new(), |mut map, label| {
        *map.entry(label).or_default() += 1;
        map
    })
}

const FILTERS: [&str; 16] = [
    "key0",
    "!key0",
    "key0=v0",
    "key0=v1|v2|nope",
    "key0!=v0|v3",
    "key1^1022-10",
    "key1~de:2",
    "!key1",
    "key2~STRASSE",
    "key2~straße 1",
    "key3=V0|V1",
    "key3!=V0",
    "key4",
    "nope",
    "!nope",
    "key5!=nope",
];

#[test]
fn queries_match_plain_counting() {
    let mut rng = Rng(42);
    let objects = random_objects(&mut rng, 4000);
    let (_dir, index) = index_of(&objects, 700);
    let value_totals = |key: &str| {
        overall(
            objects
                .iter()
                .filter_map(|o| o.tags.get(key))
                .map(String::as_str),
        )
    };
    let key_totals = overall(
        objects
            .iter()
            .flat_map(|o| o.tags.keys())
            .map(String::as_str),
    );

    for round in 0..400 {
        let types: Vec<ObjectType> = ObjectType::ALL
            .into_iter()
            .filter(|_| rng.below(2) == 0)
            .collect();
        let filters: Vec<Filter> = (0..rng.below(4))
            .map(|_| rng.pick(&FILTERS).parse().unwrap())
            .collect();
        let context = format!("round {round}: {types:?} {filters:?}");
        let expected = select(&objects, &types, &filters);
        let selection = query::select(&index, &types, &filters);
        assert_eq!(selection.total(), expected.len() as u64, "{context}");
        let by_type = PerType::from_fn(|t| expected.iter().filter(|o| o.kind == t).count() as u64);
        assert_eq!(selection.by_type(), by_type, "{context}");

        let limit = rng.below(12);
        let key = format!("key{}", rng.below(9));
        let with_key = || {
            expected
                .iter()
                .filter_map(|o| o.tags.get(&key))
                .map(String::as_str)
        };
        let ranked = ranking(with_key(), &value_totals(&key));
        let breakdown = selection.breakdown(&key, limit);
        let values: Vec<_> = breakdown
            .values
            .iter()
            .map(|v| (v.value.clone(), v.count))
            .collect();
        assert_eq!(
            values,
            ranked[..limit.min(ranked.len())],
            "{context} by {key}"
        );
        assert_eq!(
            breakdown.missing,
            (expected.len() - with_key().count()) as u64,
            "{context} by {key}"
        );
        assert_eq!(
            breakdown.distinct,
            ranked.len() as u64,
            "{context} by {key}"
        );
        let listed: u64 = breakdown.values.iter().map(|v| v.count).sum();
        assert_eq!(
            listed + breakdown.other + breakdown.missing,
            breakdown.total,
            "{context} by {key}"
        );

        let by_item = selection.item_breakdown("key1", 100);
        for item in &by_item.items {
            let has = |o: &&&Object| {
                o.tags
                    .get("key1")
                    .is_some_and(|v| items::split(v).contains(&&*item.value))
            };
            assert_eq!(
                item.count,
                expected.iter().filter(has).count() as u64,
                "{context} item {}",
                item.value
            );
        }

        let keys = selection.keys(100);
        let mut found: Vec<_> = keys.keys.iter().map(|k| (k.key.clone(), k.count)).collect();
        let mut all = ranking(
            expected
                .iter()
                .flat_map(|o| o.tags.keys())
                .map(String::as_str),
            &key_totals,
        );
        found.sort();
        all.sort();
        assert_eq!(found, all, "{context}");
        assert!(keys.keys.is_sorted_by_key(|k| std::cmp::Reverse(k.count)));

        let other_key = format!("key{}", rng.below(9));
        check_matrix(&selection, &expected, [&key, &other_key], limit, &context);
    }
}

fn check_matrix(
    selection: &query::Selection,
    expected: &[&Object],
    keys: [&str; 2],
    limit: usize,
    context: &str,
) {
    let matrix = selection.matrix(keys[0], keys[1], limit, 3);
    let bucket_of = |object: &Object, key: &str, buckets: &[query::BucketCount]| {
        let wanted = match object.tags.get(key) {
            None => Bucket::Missing,
            Some(value) => {
                let own = Bucket::Value {
                    value: value.clone(),
                };
                if buckets.iter().any(|b| b.bucket == own) {
                    own
                } else {
                    Bucket::Other
                }
            }
        };
        buckets.iter().position(|b| b.bucket == wanted).unwrap()
    };
    let mut cells = vec![vec![0; matrix.columns.len()]; matrix.rows.len()];
    for object in expected {
        cells[bucket_of(object, keys[0], &matrix.rows)]
            [bucket_of(object, keys[1], &matrix.columns)] += 1;
    }
    assert_eq!(matrix.cells, cells, "{context} {keys:?}");
    for (row, cells) in matrix.rows.iter().zip(&cells) {
        assert_eq!(row.count, cells.iter().sum::<u64>(), "{context} {keys:?}");
    }
    for (i, column) in matrix.columns.iter().enumerate() {
        assert_eq!(
            column.count,
            cells.iter().map(|row| row[i]).sum::<u64>(),
            "{context} {keys:?}"
        );
    }
    let top = selection.breakdown(keys[0], limit).values;
    let listed: Vec<_> = matrix
        .rows
        .iter()
        .take(top.len())
        .map(|r| r.count)
        .collect();
    assert_eq!(
        listed,
        top.iter().map(|v| v.count).collect::<Vec<_>>(),
        "{context} {keys:?}"
    );
}

#[test]
fn meta_describes_the_data() {
    let objects = random_objects(&mut Rng(1), 500);
    let (_dir, index) = index_of(&objects, 90);
    let count = |test: &dyn Fn(&Object) -> bool| {
        PerType::from_fn(|t| objects.iter().filter(|o| o.kind == t && test(o)).count() as u64)
    };
    let meta = index.meta();
    assert_eq!(meta.region, "test");
    assert_eq!(meta.timestamp, Some(TIMESTAMP.cast_signed()));
    assert_eq!(meta.objects, count(&|_| true));
    assert_eq!(meta.tagged, count(&|o| !o.tags.is_empty()));
    assert_eq!(
        meta.tags,
        objects.iter().map(|o| o.tags.len() as u64).sum::<u64>()
    );
}

#[test]
fn file_does_not_depend_on_block_layout_or_object_order() {
    let mut objects = random_objects(&mut Rng(5), 3000);
    let (a, _) = index_of(&objects, 3000);
    objects.reverse();
    let (b, _) = index_of(&objects, 64);
    let read = |dir: &TempDir| std::fs::read(dir.path().join("out.tagfacets")).unwrap();
    assert!(read(&a) == read(&b));
}

#[test]
fn search_puts_exact_matches_first() {
    let way = |tags: &[(&str, &str)]| Object::new(ObjectType::Way, tags);
    let objects = [
        way(&[("surface", "asphalt"), ("surface:note", "Asphalt")]),
        way(&[("surface", "asphalt"), ("cycleway:surface", "asphalt:fine")]),
        way(&[("surface", "asphalt:fine"), ("cycleway:surface", "x")]),
        way(&[("surface", "fine"), ("cycleway:surface", "x")]),
        way(&[("cycleway:surface", "x"), ("name", "Asphaltweg")]),
        way(&[("cycleway:surface", "x")]),
    ];
    let (_dir, index) = index_of(&objects, 10);
    let keys = |text| {
        query::search_keys(&index, text, 9)
            .into_iter()
            .map(|k| k.key)
            .collect::<Vec<_>>()
    };
    assert_eq!(
        keys("surface"),
        ["surface", "cycleway:surface", "surface:note"]
    );
    assert_eq!(
        keys("SURF"),
        ["cycleway:surface", "surface", "surface:note"]
    );
    let values = |key, text| {
        let found = query::search_values(&index, key, text, 9);
        found
            .into_iter()
            .map(|t| format!("{}={}", t.key, t.value))
            .collect::<Vec<_>>()
    };
    assert_eq!(
        values(Some("surface"), "fine"),
        ["surface=fine", "surface=asphalt:fine"]
    );
    assert_eq!(values(Some("nope"), "fine"), Vec::<String>::new());
    let all: BTreeSet<_> = values(None, "asphalt").into_iter().collect();
    assert_eq!(all.len(), 5);
    assert_eq!(values(None, "asphalt")[0], "surface=asphalt");
    assert_eq!(query::search_values(&index, None, "asphalt", 2).len(), 2);
}

#[test]
fn damaged_files_are_refused() {
    let (dir, _) = index_of(&random_objects(&mut Rng(3), 200), 50);
    let path = dir.path().join("out.tagfacets");
    let good = std::fs::read(&path).unwrap();
    let mut wrong_version = good.clone();
    wrong_version[8] = 99;
    for (name, bytes) in [
        ("empty", Vec::new()),
        ("not an index", b"hello".repeat(100)),
        ("version", wrong_version),
        ("cut off", good[..good.len() - 64].to_vec()),
    ] {
        let bad = dir.path().join("bad.tagfacets");
        std::fs::write(&bad, bytes).unwrap();
        assert!(Index::open(&bad).is_err(), "{name}");
    }
}
