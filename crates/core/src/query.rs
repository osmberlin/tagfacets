//! Questions to an index. All answers are exact counts of objects.

use std::borrow::Cow;
use std::cmp::Reverse;

use rayon::prelude::*;
use rustc_hash::FxHashMap;
use serde::Serialize;

use crate::filter::{Filter, Matcher};
use crate::index::{Index, KeyId, ValueId};
use crate::items::{self, ItemFinder};
use crate::object::ObjectType;
use crate::runs::{self, List, Run};
use crate::text::TextFinder;

/// Values checked together before looking at the current top N again.
const VALUES_PER_STEP: usize = 4096;
/// Largest number of lists one thread takes at a time. Small, because keys and values start with
/// their most frequent entries: the first few can be most of the work.
const LISTS_PER_TASK: usize = 64;

/// The objects that match some filters.
#[derive(Debug)]
pub struct Selection<'a> {
    index: &'a Index,
    runs: Vec<Run>,
    total: u64,
    /// Keys that every selected object has, because a condition asks for them.
    required: Vec<KeyId>,
}

/// Which entries of a list to return: those that contain `text`, ignoring case. An entry that equals
/// `text` comes first, the others follow by descending count.
#[derive(Clone, Copy, Debug)]
pub struct Page<'a> {
    /// Text to look for. Empty matches everything.
    pub text: &'a str,
    /// Longest list to return.
    pub limit: usize,
}

impl Page<'_> {
    /// Sort entries, given with their count, and cut the list. Equal counts keep their order.
    fn cut<'n, T: Copy>(self, entries: &mut Vec<(T, u64)>, name: impl Fn(T) -> &'n str) {
        let exact = |entry: T| !self.text.is_empty() && name(entry) == self.text;
        let mut order: Vec<(bool, Reverse<u64>, usize)> =
            entries.iter().enumerate().map(|(at, &(entry, n))| (!exact(entry), Reverse(n), at)).collect();
        // Sorting only what stays is much faster for keys with hundreds of thousands of values.
        if self.limit < order.len() {
            order.select_nth_unstable(self.limit);
            order.truncate(self.limit);
        }
        order.sort_unstable();
        *entries = order.into_iter().map(|(_, _, at)| entries[at]).collect();
    }
}

/// Number of objects with one value of a key.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "schema", derive(schemars::JsonSchema))]
pub struct ValueCount {
    /// The value.
    pub value: String,
    /// Selected objects with this value.
    pub count: u64,
}

/// How the selected objects split by the values of one key.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "schema", derive(schemars::JsonSchema))]
pub struct Breakdown {
    /// Selected objects.
    pub total: u64,
    /// Selected objects without the key.
    pub missing: u64,
    /// Different values among the selected objects, or those of them that contain the search text.
    pub distinct: u64,
    /// The most frequent values.
    pub values: Vec<ValueCount>,
    /// Selected objects whose value is not listed in `values`.
    pub other: u64,
}

/// How the selected objects split by the items inside the values of one key.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "schema", derive(schemars::JsonSchema))]
pub struct ItemBreakdown {
    /// Selected objects.
    pub total: u64,
    /// Selected objects without the key.
    pub missing: u64,
    /// Different items among the selected objects, ignoring case.
    pub distinct: u64,
    /// The most frequent items. An object counts once for each of its items, so the counts can add
    /// up to more than `total`.
    pub items: Vec<ValueCount>,
}

/// One row or column of a [`Matrix`].
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "schema", derive(schemars::JsonSchema))]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Bucket {
    /// Objects with this value.
    Value {
        /// The value.
        value: String,
    },
    /// Objects with any value that has no bucket of its own.
    Other,
    /// Objects without the key.
    Missing,
}

/// A bucket and the number of selected objects in it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "schema", derive(schemars::JsonSchema))]
pub struct BucketCount {
    /// Which objects.
    #[serde(flatten)]
    pub bucket: Bucket,
    /// Selected objects in this bucket.
    pub count: u64,
}

/// The selected objects by the values of two keys.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "schema", derive(schemars::JsonSchema))]
pub struct Matrix {
    /// Selected objects.
    pub total: u64,
    /// Buckets of the first key: its top values, then `other`, then `missing`.
    pub rows: Vec<BucketCount>,
    /// Buckets of the second key, in the same order.
    pub columns: Vec<BucketCount>,
    /// `cells[row][column]` is the number of objects in both buckets.
    pub cells: Vec<Vec<u64>>,
}

/// A key and how many objects carry it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "schema", derive(schemars::JsonSchema))]
pub struct KeyCount {
    /// The key.
    pub key: String,
    /// Selected objects with the key.
    pub count: u64,
    /// All objects with the key, selected or not.
    pub count_all: u64,
}

/// The keys that occur on the selected objects.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "schema", derive(schemars::JsonSchema))]
pub struct Keys {
    /// Selected objects.
    pub total: u64,
    /// Different keys among the selected objects, or those of them that contain the search text.
    pub distinct: u64,
    /// The most frequent keys.
    pub keys: Vec<KeyCount>,
    /// Selected objects without any key besides those that the conditions ask for.
    pub no_other_key: u64,
}

/// A tag and how many objects carry it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "schema", derive(schemars::JsonSchema))]
pub struct TagCount {
    /// The key.
    pub key: String,
    /// The value.
    pub value: String,
    /// Objects with this tag: the selected ones, or all of them in a search.
    pub count: u64,
}

/// The tags that occur on the selected objects.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "schema", derive(schemars::JsonSchema))]
pub struct Tags {
    /// Selected objects.
    pub total: u64,
    /// The most frequent tags. Leaves out the keys that the conditions ask for.
    pub tags: Vec<TagCount>,
}

/// Select the objects of the given types that match every filter. No types means all types.
#[must_use]
pub fn select<'a>(index: &'a Index, types: &[ObjectType], filters: &[Filter]) -> Selection<'a> {
    let wanted = ObjectType::ALL.into_iter().filter(|t| types.is_empty() || types.contains(t));
    let mut selected = runs::union(wanted.map(|t| index.type_run(t)).collect());

    // Rare conditions first: everything after them has less to do.
    let mut filters: Vec<(&Filter, Option<KeyId>)> =
        filters.iter().map(|f| (f, index.find_key(&f.key))).collect();
    filters.sort_by_key(|(filter, key)| cost(index, &filter.matcher, *key));
    let asks = |(filter, key): &(&Filter, Option<KeyId>)| key.filter(|_| filter.matcher != Matcher::Missing);
    let required = filters.iter().filter_map(asks).collect();
    for (filter, key) in filters {
        if selected.is_empty() {
            break;
        }
        selected = apply(index, selected, &filter.matcher, key);
    }
    Selection { index, total: runs::total(&selected), runs: selected, required }
}

/// Rough number of objects a condition leaves. Conditions that remove objects come last.
fn cost(index: &Index, matcher: &Matcher, key: Option<KeyId>) -> u64 {
    let Some(key) = key else { return 0 };
    match matcher {
        Matcher::Exists | Matcher::Contains(_) | Matcher::HasItem(_) => index.key_count(key),
        Matcher::In(values) => {
            values.iter().filter_map(|v| index.find_value(key, v)).map(|v| index.value_count(v)).sum()
        }
        Matcher::Missing | Matcher::NotIn(_) => u64::MAX,
    }
}

fn apply(index: &Index, selected: Vec<Run>, matcher: &Matcher, key: Option<KeyId>) -> Vec<Run> {
    let Some(key) = key else {
        return if *matcher == Matcher::Missing { selected } else { Vec::new() };
    };
    let find = |values: &[String]| values.iter().filter_map(|v| index.find_value(key, v)).collect::<Vec<_>>();
    match matcher {
        Matcher::Exists => runs::intersect(&selected, index.key_runs(key)),
        Matcher::Missing => without(&selected, index.key_runs(key)),
        Matcher::In(values) => with_any(index, &selected, &find(values)),
        Matcher::NotIn(values) => {
            let with_key = runs::intersect(&selected, index.key_runs(key));
            let excluded = with_any(index, &with_key, &find(values));
            runs::subtract(&with_key, excluded.into_iter())
        }
        Matcher::Contains(text) => {
            let values = TextFinder::new(text).values(index, key, usize::MAX, |_| true);
            with_any(index, &selected, &values)
        }
        Matcher::HasItem(item) => {
            let finder = ItemFinder::new(item);
            let longest = finder.longest().unwrap_or_default();
            let values = TextFinder::new(longest).values(index, key, usize::MAX, |text| finder.is_in(text));
            with_any(index, &selected, &values)
        }
    }
}

/// The part of `selected` that is not in `list`. Reads only the parts of the list it needs.
fn without(selected: &[Run], list: List) -> Vec<Run> {
    runs::subtract(selected, runs::intersect(selected, list).into_iter())
}

/// The part of `selected` with any of `values`.
fn with_any(index: &Index, selected: &[Run], values: &[ValueId]) -> Vec<Run> {
    let parts: Vec<Run> = values
        .par_iter()
        .with_max_len(LISTS_PER_TASK)
        .flat_map_iter(|&value| runs::intersect(selected, index.value_runs(value)))
        .collect();
    runs::union(parts)
}

impl Selection<'_> {
    /// Number of selected objects.
    #[must_use]
    pub fn total(&self) -> u64 {
        self.total
    }

    /// Selected objects by type.
    #[must_use]
    pub fn by_type(&self) -> crate::index::PerType {
        crate::index::PerType::from_fn(|t| {
            let of_type = [self.index.type_run(t)];
            runs::total(&runs::overlap(&self.runs, &of_type))
        })
    }

    /// Split by the values of `key`.
    #[must_use]
    pub fn breakdown(&self, key: &str, page: Page) -> Breakdown {
        let Some(key) = self.index.find_key(key) else {
            return Breakdown {
                total: self.total,
                missing: self.total,
                distinct: 0,
                values: Vec::new(),
                other: 0,
            };
        };
        let with_key = self.with_key(key);
        let (mut counts, distinct) = if page.text.is_empty() && with_key == self.index.key_count(key) {
            // The selection holds every object with the key, so the counts are the stored ones and the
            // values are in order already.
            let values = self.index.values(key);
            let distinct = values.len() as u64;
            let first = values.into_iter().take(page.limit);
            (first.map(|value| (value, self.index.value_count(value))).collect(), distinct)
        } else {
            let counts = self.value_counts(key, page.text);
            let distinct = counts.len() as u64;
            (counts, distinct)
        };
        page.cut(&mut counts, |value| self.index.value_name(value));
        let listed: u64 = counts.iter().map(|(_, n)| n).sum();
        Breakdown {
            total: self.total,
            missing: self.total - with_key,
            distinct,
            other: with_key - listed,
            values: counts
                .into_iter()
                .map(|(v, count)| ValueCount { value: self.index.value_name(v).to_owned(), count })
                .collect(),
        }
    }

    /// Split by the items inside the values of `key`, for keys like `traffic_sign`.
    #[must_use]
    pub fn item_breakdown(&self, key: &str, limit: usize) -> ItemBreakdown {
        let key = self.index.find_key(key);
        let mut spellings: FxHashMap<&str, u64> = FxHashMap::default();
        for (value, count) in key.map(|key| self.value_counts(key, "")).unwrap_or_default() {
            // Every object has one value per key, so adding up over values counts no object twice.
            for item in items::split(self.index.value_name(value)) {
                *spellings.entry(item).or_default() += count;
            }
        }
        let mut spellings: Vec<(&str, u64)> = spellings.into_iter().collect();
        spellings.sort_unstable_by_key(|&(item, n)| (Reverse(n), item));
        // Spellings that only differ in case are one item, shown in its most frequent spelling.
        let mut by_item: FxHashMap<Cow<str>, (&str, u64)> = FxHashMap::default();
        for (item, count) in spellings {
            by_item.entry(items::lower(item)).or_insert((item, 0)).1 += count;
        }
        let distinct = by_item.len() as u64;
        let mut items: Vec<(&str, u64)> = by_item.into_values().collect();
        items.sort_unstable_by_key(|&(item, n)| (Reverse(n), item));
        items.truncate(limit);
        ItemBreakdown {
            total: self.total,
            missing: self.total - key.map_or(0, |key| self.with_key(key)),
            distinct,
            items: items
                .into_iter()
                .map(|(item, count)| ValueCount { value: item.to_owned(), count })
                .collect(),
        }
    }

    /// Cross table of the top values of two keys.
    #[must_use]
    pub fn matrix(&self, row_key: &str, column_key: &str, rows: usize, columns: usize) -> Matrix {
        let row_key = self.index.find_key(row_key);
        let column_key = self.index.find_key(column_key);
        let top = |key: Option<KeyId>, limit| -> Vec<ValueId> {
            let values = key.map(|key| self.top_values(key, limit)).unwrap_or_default();
            values.into_iter().map(|(value, _)| value).collect()
        };
        let (row_values, column_values) = (top(row_key, rows), top(column_key, columns));

        let split = |part: &[Run]| -> Vec<u64> { self.split(part, column_key, &column_values) };
        let column_totals = split(&self.runs);
        let value_rows: Vec<Vec<u64>> = row_values
            .par_iter()
            .map(|&value| split(&runs::intersect(&self.runs, self.index.value_runs(value))))
            .collect();
        let missing = match row_key {
            Some(key) => split(&without(&self.runs, self.index.key_runs(key))),
            None => column_totals.clone(),
        };
        let mut other = column_totals.clone();
        for row in value_rows.iter().chain([&missing]) {
            for (rest, n) in other.iter_mut().zip(row) {
                *rest -= n;
            }
        }
        let mut cells = value_rows;
        cells.extend([other, missing]);
        let row_totals: Vec<u64> = cells.iter().map(|row| row.iter().sum()).collect();
        Matrix {
            total: self.total,
            rows: self.buckets(&row_values, &row_totals),
            columns: self.buckets(&column_values, &column_totals),
            cells,
        }
    }

    /// The keys on the selected objects.
    #[must_use]
    pub fn keys(&self, page: Page) -> Keys {
        let mut counts = self.key_counts();
        let no_other_key = self.no_other_key(&counts);
        let finder = TextFinder::new(page.text);
        counts.retain(|&(key, _)| finder.is_in(self.index.key_name(key)));
        let distinct = counts.len() as u64;
        page.cut(&mut counts, |key| self.index.key_name(key));
        let keys = counts.into_iter().map(|(key, count)| KeyCount {
            key: self.index.key_name(key).to_owned(),
            count,
            count_all: self.index.key_count(key),
        });
        Keys { total: self.total, distinct, keys: keys.collect(), no_other_key }
    }

    /// The most frequent tags on the selected objects, besides the keys that the conditions ask for.
    #[must_use]
    pub fn tags(&self, limit: usize) -> Tags {
        let mut keys = self.key_counts();
        keys.retain(|(key, _)| !self.required.contains(key));
        keys.sort_by_key(|&(_, n)| Reverse(n));
        let mut top: Vec<((KeyId, ValueId), u64)> = Vec::new();
        for (key, with_key) in keys {
            // No tag is more frequent than its key.
            if top.len() == limit && top.last().is_none_or(|&(_, weakest)| with_key <= weakest) {
                break;
            }
            top.extend(self.top_values(key, limit).into_iter().map(|(value, n)| ((key, value), n)));
            keep_top(&mut top, limit);
        }
        Tags {
            total: self.total,
            tags: top.into_iter().map(|(tag, n)| tag_count(self.index, tag, n)).collect(),
        }
    }

    /// The keys that occur in the selection, in index order.
    fn key_counts(&self) -> Vec<(KeyId, u64)> {
        let keys = self.index.keys().par_iter().with_max_len(LISTS_PER_TASK);
        keys.map(|&key| (key, self.with_key(key))).filter(|&(_, n)| n > 0).collect()
    }

    /// Count the objects that have none of `keys` besides the required ones.
    fn no_other_key(&self, keys: &[(KeyId, u64)]) -> u64 {
        if self.required.is_empty() {
            // The index only holds objects with tags.
            return 0;
        }
        let mut others: Vec<_> = keys.iter().filter(|(key, _)| !self.required.contains(key)).collect();
        // Frequent keys first: they leave little for the many rare ones.
        others.sort_by_key(|&&(_, n)| Reverse(n));
        let mut left = Cow::Borrowed(&self.runs);
        for &(key, _) in others {
            if left.is_empty() {
                break;
            }
            let hit = runs::intersect(&left, self.index.key_runs(key));
            if !hit.is_empty() {
                left = Cow::Owned(runs::subtract(&left, hit.into_iter()));
            }
        }
        runs::total(&left)
    }

    fn with_key(&self, key: KeyId) -> u64 {
        runs::count_overlap(&self.runs, self.index.key_runs(key))
    }

    fn with_value(&self, value: ValueId) -> u64 {
        runs::count_overlap(&self.runs, self.index.value_runs(value))
    }

    /// The values of `key` that contain `text` and occur in the selection, in index order.
    fn value_counts(&self, key: KeyId, text: &str) -> Vec<(ValueId, u64)> {
        let values: Vec<ValueId> = if text.is_empty() {
            self.index.values(key).into_iter().collect()
        } else {
            TextFinder::new(text).values(self.index, key, usize::MAX, |_| true)
        };
        values
            .into_par_iter()
            .with_max_len(LISTS_PER_TASK)
            .map(|value| (value, self.with_value(value)))
            .filter(|&(_, n)| n > 0)
            .collect()
    }

    /// The most frequent values of `key` in the selection. Stops as soon as the remaining values
    /// are too rare in the whole dataset to still make it into the list.
    fn top_values(&self, key: KeyId, limit: usize) -> Vec<(ValueId, u64)> {
        let values: Vec<ValueId> = self.index.values(key).into_iter().collect();
        let mut top: Vec<(ValueId, u64)> = Vec::new();
        for step in values.chunks(VALUES_PER_STEP) {
            let weakest = if top.len() == limit { top.last().map_or(u64::MAX, |&(_, n)| n) } else { 0 };
            if self.index.value_count(step[0]) <= weakest {
                break;
            }
            top.par_extend(
                step.par_iter()
                    .with_max_len(LISTS_PER_TASK)
                    .map(|&value| (value, self.with_value(value)))
                    .filter(|&(_, n)| n > 0),
            );
            keep_top(&mut top, limit);
        }
        top
    }

    /// Count the objects of `part` per value, then those with another value, then those without `key`.
    fn split(&self, part: &[Run], key: Option<KeyId>, values: &[ValueId]) -> Vec<u64> {
        let total = runs::total(part);
        let with_key = key.map_or(0, |key| runs::count_overlap(part, self.index.key_runs(key)));
        let mut counts: Vec<u64> =
            values.iter().map(|&value| runs::count_overlap(part, self.index.value_runs(value))).collect();
        let listed: u64 = counts.iter().sum();
        counts.extend([with_key - listed, total - with_key]);
        counts
    }

    fn buckets(&self, values: &[ValueId], counts: &[u64]) -> Vec<BucketCount> {
        let values = values.iter().map(|&v| Bucket::Value { value: self.index.value_name(v).to_owned() });
        let buckets = values.chain([Bucket::Other, Bucket::Missing]);
        buckets.zip(counts).map(|(bucket, &count)| BucketCount { bucket, count }).collect()
    }
}

/// Keep the `limit` highest counts, highest first. Equal counts stay in index order.
fn keep_top<T>(counts: &mut Vec<(T, u64)>, limit: usize) {
    counts.sort_by_key(|&(_, n)| Reverse(n));
    counts.truncate(limit);
}

/// Tags of any key whose value contains the text of `page`. Counts are for the whole dataset.
#[must_use]
pub fn search_tags(index: &Index, page: Page) -> Vec<TagCount> {
    let finder = TextFinder::new(page.text);
    let mut found: Vec<((KeyId, ValueId), u64)> = index
        .keys()
        .par_iter()
        .flat_map_iter(|&key| {
            // Values come in order of frequency, so after `limit` hits only an exact match counts.
            let hits = finder.values(index, key, page.limit, |_| true).into_iter();
            let exact = index.find_value(key, page.text);
            hits.filter(move |&v| Some(v) != exact).chain(exact).map(move |v| (key, v))
        })
        .map(|(key, value)| ((key, value), index.value_count(value)))
        .collect();
    page.cut(&mut found, |(_, value)| index.value_name(value));
    found.into_iter().map(|(tag, count)| tag_count(index, tag, count)).collect()
}

fn tag_count(index: &Index, (key, value): (KeyId, ValueId), count: u64) -> TagCount {
    TagCount { key: index.key_name(key).to_owned(), value: index.value_name(value).to_owned(), count }
}
