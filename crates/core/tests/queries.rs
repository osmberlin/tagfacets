//! Every query on random data must equal plain counting over the objects.

mod support;

use std::collections::{BTreeMap, BTreeSet};

use support::{Object, Rng, random_objects, write_pbf, write_raw_ways};
use tagfacets_core::index::{Index, PerType};
use tagfacets_core::query::{self, Bucket, Page};
use tagfacets_core::{Filter, Matcher, ObjectType, build, items};
use tempfile::TempDir;

const TIMESTAMP: u64 = 1_790_000_000;

fn index_of(objects: &[Object], per_block: usize) -> (TempDir, Index) {
    let dir = tempfile::tempdir().unwrap();
    let (pbf, out) = (dir.path().join("in.osm.pbf"), dir.path().join("out.tagfacets"));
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
        Matcher::Contains(text) => value.is_some_and(|v| v.to_lowercase().contains(&text.to_lowercase())),
        Matcher::HasItem(item) => value.is_some_and(|v| items::ItemFinder::new(item).is_in(v)),
    }
}

fn select<'o>(objects: &'o [Object], types: &[ObjectType], filters: &[Filter]) -> Vec<&'o Object> {
    let of_type = |o: &&Object| types.is_empty() || types.contains(&o.kind);
    let tagged = objects.iter().filter(|o| !o.tags.is_empty()).filter(of_type);
    tagged.filter(|o| filters.iter().all(|f| matches(o, f))).collect()
}

/// Count by a label and sort like the index does: by count, then by total count, then by name.
fn ranking<'a>(labels: impl Iterator<Item = &'a str>, overall: &BTreeMap<&str, u64>) -> Vec<(String, u64)> {
    let mut counts: BTreeMap<&str, u64> = BTreeMap::new();
    labels.for_each(|label| *counts.entry(label).or_default() += 1);
    let mut list: Vec<_> = counts.into_iter().collect();
    list.sort_by_key(|&(label, n)| (std::cmp::Reverse(n), std::cmp::Reverse(overall[label]), label));
    list.into_iter().map(|(label, n)| (label.to_owned(), n)).collect()
}

fn overall<'a>(labels: impl Iterator<Item = &'a str>) -> BTreeMap<&'a str, u64> {
    labels.fold(BTreeMap::new(), |mut map, label| {
        *map.entry(label).or_default() += 1;
        map
    })
}

fn all(limit: usize) -> Page<'static> {
    Page { text: "", limit }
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
    let value_totals =
        |key: &str| overall(objects.iter().filter_map(|o| o.tags.get(key)).map(String::as_str));
    let key_totals = overall(objects.iter().flat_map(|o| o.tags.keys()).map(String::as_str));

    for round in 0..400 {
        let types: Vec<ObjectType> = ObjectType::ALL.into_iter().filter(|_| rng.below(2) == 0).collect();
        let filters: Vec<Filter> = (0..rng.below(4)).map(|_| rng.pick(&FILTERS).parse().unwrap()).collect();
        let context = format!("round {round}: {types:?} {filters:?}");
        let expected = select(&objects, &types, &filters);
        let selection = query::select(&index, &types, &filters);
        assert_eq!(selection.total(), expected.len() as u64, "{context}");
        let by_type = PerType::from_fn(|t| expected.iter().filter(|o| o.kind == t).count() as u64);
        assert_eq!(selection.by_type(), by_type, "{context}");

        let limit = rng.below(12);
        let key = format!("key{}", rng.below(9));
        let with_key = || expected.iter().filter_map(|o| o.tags.get(&key)).map(String::as_str);
        let ranked = ranking(with_key(), &value_totals(&key));
        let breakdown = selection.breakdown(&key, all(limit));
        let values: Vec<_> = breakdown.values.iter().map(|v| (v.value.clone(), v.count)).collect();
        assert_eq!(values, ranked[..limit.min(ranked.len())], "{context} by {key}");
        assert_eq!(breakdown.missing, (expected.len() - with_key().count()) as u64, "{context} by {key}");
        assert_eq!(breakdown.distinct, ranked.len() as u64, "{context} by {key}");
        let listed: u64 = breakdown.values.iter().map(|v| v.count).sum();
        assert_eq!(listed + breakdown.other + breakdown.missing, breakdown.total, "{context} by {key}");

        let text = *rng.pick(&["1", "V2", "straße 4", "x"]);
        let found = selection.breakdown(&key, Page { text, limit: 1000 });
        let contains = |(value, _): &&(String, u64)| value.to_lowercase().contains(&text.to_lowercase());
        let mut searched: Vec<_> = ranked.iter().filter(contains).cloned().collect();
        searched.sort_by_key(|(value, _)| value != text);
        let values: Vec<_> = found.values.into_iter().map(|v| (v.value, v.count)).collect();
        assert_eq!(values, searched, "{context} by {key} with {text}");
        assert_eq!(found.missing, breakdown.missing, "{context} by {key} with {text}");

        let by_item = selection.item_breakdown("key1", 100);
        let signs = || expected.iter().filter_map(|o| o.tags.get("key1"));
        assert_eq!(by_item.missing, (expected.len() - signs().count()) as u64, "{context}");
        let distinct: BTreeSet<_> = signs().flat_map(|v| items::split(v)).collect();
        assert_eq!(by_item.distinct, distinct.len() as u64, "{context}");
        for item in &by_item.items {
            let has =
                |o: &&&Object| o.tags.get("key1").is_some_and(|v| items::split(v).contains(&&*item.value));
            assert_eq!(
                item.count,
                expected.iter().filter(has).count() as u64,
                "{context} item {}",
                item.value
            );
        }

        let keys = selection.keys(all(100));
        let mut found: Vec<_> = keys.keys.iter().map(|k| (k.key.clone(), k.count)).collect();
        let mut all = ranking(expected.iter().flat_map(|o| o.tags.keys()).map(String::as_str), &key_totals);
        found.sort();
        all.sort();
        assert_eq!(keys.distinct, all.len() as u64, "{context}");
        assert_eq!(found, all, "{context}");
        assert!(keys.keys.is_sorted_by_key(|k| std::cmp::Reverse(k.count)));

        check_others(&selection, &expected, &filters, &context);

        let other_key = format!("key{}", rng.below(9));
        check_matrix(&selection, &expected, [&key, &other_key], limit, &context);
    }
}

/// Whatever the objects have besides the keys that the conditions ask for.
fn check_others(selection: &query::Selection, expected: &[&Object], filters: &[Filter], context: &str) {
    let asked = |key: &String| filters.iter().any(|f| f.key == *key && f.matcher != Matcher::Missing);
    let bare = expected.iter().filter(|o| o.tags.keys().all(asked)).count() as u64;
    assert_eq!(selection.keys(all(1)).no_other_key, bare, "{context}");

    let mut counts: BTreeMap<(&str, &str), u64> = BTreeMap::new();
    for (key, value) in expected.iter().flat_map(|o| &o.tags).filter(|(key, _)| !asked(key)) {
        *counts.entry((key, value)).or_default() += 1;
    }
    let mut ranked: Vec<u64> = counts.values().copied().collect();
    ranked.sort_by_key(|&n| std::cmp::Reverse(n));
    for limit in [0, 1, 7, 1000] {
        let found = selection.tags(limit).tags;
        // Tags with equal counts have no order of their own, so compare the counts.
        let found_counts: Vec<u64> = found.iter().map(|t| t.count).collect();
        assert_eq!(found_counts, ranked[..limit.min(ranked.len())], "{context} limit {limit}");
        assert!(found.iter().all(|t| counts[&(&*t.key, &*t.value)] == t.count), "{context} limit {limit}");
        let different: BTreeSet<_> = found.iter().map(|t| (&t.key, &t.value)).collect();
        assert_eq!(different.len(), found.len(), "{context} limit {limit}");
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
                let own = Bucket::Value { value: value.clone() };
                if buckets.iter().any(|b| b.bucket == own) { own } else { Bucket::Other }
            }
        };
        buckets.iter().position(|b| b.bucket == wanted).unwrap()
    };
    let mut cells = vec![vec![0; matrix.columns.len()]; matrix.rows.len()];
    for object in expected {
        cells[bucket_of(object, keys[0], &matrix.rows)][bucket_of(object, keys[1], &matrix.columns)] += 1;
    }
    assert_eq!(matrix.cells, cells, "{context} {keys:?}");
    for (row, cells) in matrix.rows.iter().zip(&cells) {
        assert_eq!(row.count, cells.iter().sum::<u64>(), "{context} {keys:?}");
    }
    for (i, column) in matrix.columns.iter().enumerate() {
        assert_eq!(column.count, cells.iter().map(|row| row[i]).sum::<u64>(), "{context} {keys:?}");
    }
    let top = selection.breakdown(keys[0], all(limit)).values;
    let listed: Vec<_> = matrix.rows.iter().take(top.len()).map(|r| r.count).collect();
    assert_eq!(listed, top.iter().map(|v| v.count).collect::<Vec<_>>(), "{context} {keys:?}");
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
    assert_eq!(meta.tags, objects.iter().map(|o| o.tags.len() as u64).sum::<u64>());
}

#[test]
fn file_does_not_depend_on_block_layout_or_object_order() {
    let mut objects = random_objects(&mut Rng(5), 3000);
    let (a, _) = index_of(&objects, 3000);
    objects.reverse();
    // More blocks than the builder reads in one step.
    let (b, _) = index_of(&objects, 30);
    let read = |dir: &TempDir| std::fs::read(dir.path().join("out.tagfacets")).unwrap();
    assert!(read(&a).eq(&read(&b)), "the files differ");
}

#[test]
fn search_puts_exact_matches_first() {
    let way = |tags: &[(&str, &str)]| Object::new(ObjectType::Way, tags);
    let objects = [
        way(&[("surface", "asphalt"), ("surface:note", "Asphalt")]),
        way(&[("surface", "asphalt"), ("cycleway:surface", "asphalt:fine")]),
        way(&[("surface", "asphalt:fine"), ("cycleway:surface", "x")]),
        way(&[("surface", "asphalt:fine"), ("cycleway:surface", "x")]),
        way(&[("surface", "fine"), ("cycleway:surface", "x")]),
        way(&[("cycleway:surface", "x"), ("name", "Asphaltweg")]),
        way(&[("cycleway:surface", "x")]),
    ];
    let (_dir, index) = index_of(&objects, 10);
    let selection = query::select(&index, &[], &[]);
    let keys = |text| {
        let found = selection.keys(Page { text, limit: 9 });
        found.keys.into_iter().map(|k| k.key).collect::<Vec<_>>()
    };
    assert_eq!(keys("surface"), ["surface", "cycleway:surface", "surface:note"]);
    assert_eq!(keys("SURF"), ["cycleway:surface", "surface", "surface:note"]);
    let tags = |text, limit| {
        let found = query::search_tags(&index, Page { text, limit });
        found.into_iter().map(|t| format!("{}={}", t.key, t.value)).collect::<Vec<_>>()
    };
    assert_eq!(tags("fine", 9)[0], "surface=fine");
    assert_eq!(tags("fine", 9).len(), 3);
    assert_eq!(tags("asphalt", 9)[0], "surface=asphalt");
    assert_eq!(tags("asphalt", 9).into_iter().collect::<BTreeSet<_>>().len(), 5);
    // `surface=fine` is rarer than `surface=asphalt:fine`, but it is the exact match.
    assert_eq!(tags("fine", 1), ["surface=fine"]);
}

#[test]
fn an_item_counts_the_same_in_the_list_and_as_a_filter() {
    let values =
        ["tennis", "Tennis;soccer", "table_tennis", "TENNIS", "DE:tennis, tennis", "tennis[x]", "soccer"];
    let objects = values.map(|value| Object::new(ObjectType::Node, &[("sport", value)]));
    let (_dir, index) = index_of(&objects, 10);
    let list = query::select(&index, &[], &[]).item_breakdown("sport", 100);
    assert_eq!(list.items[0].count, 4);
    assert_eq!(list.distinct, 4);
    for item in list.items {
        let filter = Filter { key: "sport".into(), matcher: Matcher::HasItem(item.value.clone()) };
        assert_eq!(query::select(&index, &[], &[filter]).total(), item.count, "{}", item.value);
    }
}

#[test]
fn finds_the_top_values_of_a_key_with_many_values() {
    // The overall top values come first in the index. Among the ways, the most frequent ones are the
    // rarest overall, far behind the first few thousand values.
    let mut objects = Vec::new();
    for i in 0..6000 {
        let copies = if i < 5990 { 3 } else { 2 };
        let kind = if i < 5990 { ObjectType::Node } else { ObjectType::Way };
        objects.extend((0..copies).map(|_| Object::new(kind, &[("ref", &format!("{i:04}")), ("a", "b")])));
    }
    let (_dir, index) = index_of(&objects, 5000);
    let ways = query::select(&index, &[ObjectType::Way], &[]);
    let matrix = ways.matrix("ref", "a", 3, 1);
    assert_eq!(matrix.rows.iter().map(|r| r.count).collect::<Vec<_>>(), [2, 2, 2, 14, 0]);
    assert_eq!(matrix.rows[0].bucket, Bucket::Value { value: "5990".into() });
}

#[test]
fn reads_careless_string_tables() {
    let dir = tempfile::tempdir().unwrap();
    let (pbf, out) = (dir.path().join("in.osm.pbf"), dir.path().join("out.tagfacets"));
    // `highway` is there twice, and 4 and 5 are different broken texts that read the same.
    let strings: [&[u8]; 7] = [b"", b"highway", b"track", b"highway", b"x\xff", b"x\xfe", b"note"];
    write_raw_ways(&pbf, &strings, &[&[(1, 2), (3, 2)], &[(1, 2)], &[(3, 2), (6, 4)], &[(6, 5)]]);
    build::build(&pbf, &out, "test", |_| {}).unwrap();
    let index = Index::open(&out).unwrap();
    let total = |filter: &str| query::select(&index, &[], &[filter.parse().unwrap()]).total();
    assert_eq!((total("highway=track"), total("!highway")), (3, 1));
    assert_eq!(query::select(&index, &[], &[]).breakdown("note", all(9)).distinct, 1);
    assert_eq!(total("note=x\u{fffd}"), 2);
}

#[test]
fn does_not_replace_its_input() {
    let dir = tempfile::tempdir().unwrap();
    let pbf = dir.path().join("in.osm.pbf");
    write_pbf(&pbf, TIMESTAMP, random_objects(&mut Rng(1), 9).chunks(9));
    let before = std::fs::read(&pbf).unwrap();
    assert!(build::build(&pbf, &pbf, "test", |_| {}).is_err());
    assert_eq!(std::fs::read(&pbf).unwrap(), before);
}

#[test]
fn verify_finds_every_flipped_bit() {
    let (dir, index) = index_of(&random_objects(&mut Rng(3), 200), 50);
    index.verify().unwrap();
    let mut bytes = std::fs::read(dir.path().join("out.tagfacets")).unwrap();
    let bad = dir.path().join("bad.tagfacets");
    let mut rng = Rng(8);
    for _ in 0..500 {
        let (at, bit) = (rng.below(bytes.len()), 1 << rng.below(8));
        bytes[at] ^= bit;
        std::fs::write(&bad, &bytes).unwrap();
        // The four bytes that hold the number of sections are not used.
        let sound = Index::open(&bad).and_then(|index| index.verify()).is_ok();
        assert!(!sound || (12..16).contains(&at), "byte {at}");
        bytes[at] ^= bit;
    }
}

#[test]
fn text_search_survives_damaged_offsets() {
    let way =
        |i| Object::new(ObjectType::Way, &[("name", &format!("Weg {i}")), ("ref", &format!("K{}", i % 90))]);
    let (dir, _) = index_of(&(0..900).map(way).collect::<Vec<_>>(), 900);
    let good = std::fs::read(dir.path().join("out.tagfacets")).unwrap();
    // The table of sections starts at byte 24. The tenth section holds where the values start.
    let number =
        |at: usize| usize::try_from(u64::from_le_bytes(good[at..at + 8].try_into().unwrap())).unwrap();
    let (start, len) = (number(24 + 9 * 16), number(24 + 9 * 16 + 8));
    assert_eq!(len, (900 + 90 + 1) * 4, "this is another section");
    let bad = dir.path().join("bad.tagfacets");
    let mut rng = Rng(4);
    for _ in 0..500 {
        let mut bytes = good.clone();
        bytes[start + rng.below(len)] ^= 1 << rng.below(8);
        std::fs::write(&bad, bytes).unwrap();
        if let Ok(index) = Index::open(&bad) {
            let _ = query::search_tags(&index, Page { text: "weg 1", limit: 9 });
            let _ = query::select(&index, &[], &["name~weg 1".parse().unwrap()]);
        }
    }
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
