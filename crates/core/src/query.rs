//! Questions to an index. All answers are exact counts of objects.

use std::cmp::Reverse;

use rayon::prelude::*;
use rustc_hash::FxHashMap;
use serde::Serialize;

use crate::filter::{Filter, Matcher};
use crate::index::{Index, KeyId, ValueId};
use crate::items::{self, ItemFinder};
use crate::object::ObjectType;
use crate::runs::{self, Run};

/// Values checked together before looking at the current top N again.
const VALUES_PER_STEP: usize = 4096;
/// Smallest piece of work worth handing to another thread.
const MIN_PARALLEL: usize = 256;

/// The objects that match some filters.
#[derive(Debug)]
pub struct Selection<'a> {
    index: &'a Index,
    runs: Vec<Run>,
    total: u64,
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
    /// Different values among the selected objects.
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
    /// Different items among the selected objects.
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
    /// Different keys among the selected objects.
    pub distinct: u64,
    /// The most frequent keys.
    pub keys: Vec<KeyCount>,
}

/// A tag and how many objects carry it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "schema", derive(schemars::JsonSchema))]
pub struct TagCount {
    /// The key.
    pub key: String,
    /// The value.
    pub value: String,
    /// All objects with this tag.
    pub count: u64,
}

/// Select the objects of the given types that match every filter. No types means all types.
#[must_use]
pub fn select<'a>(index: &'a Index, types: &[ObjectType], filters: &[Filter]) -> Selection<'a> {
    let wanted = ObjectType::ALL
        .into_iter()
        .filter(|t| types.is_empty() || types.contains(t));
    let mut selected = runs::union(wanted.map(|t| index.type_run(t)).collect());

    // Rare conditions first: everything after them has less to do.
    let mut filters: Vec<(&Filter, Option<KeyId>)> = filters
        .iter()
        .map(|f| (f, index.find_key(&f.key)))
        .collect();
    filters.sort_by_key(|(filter, key)| cost(index, &filter.matcher, *key));
    for (filter, key) in filters {
        selected = apply(index, selected, &filter.matcher, key);
    }
    Selection {
        index,
        total: runs::total(&selected),
        runs: selected,
    }
}

/// Rough number of objects a condition leaves. Conditions that remove objects come last.
fn cost(index: &Index, matcher: &Matcher, key: Option<KeyId>) -> u64 {
    let Some(key) = key else { return 0 };
    match matcher {
        Matcher::Exists | Matcher::Contains(_) | Matcher::HasItem(_) => index.key_count(key),
        Matcher::In(values) => values
            .iter()
            .filter_map(|v| index.find_value(key, v))
            .map(|v| index.value_count(v))
            .sum(),
        Matcher::Missing | Matcher::NotIn(_) => u64::MAX,
    }
}

fn apply(index: &Index, selected: Vec<Run>, matcher: &Matcher, key: Option<KeyId>) -> Vec<Run> {
    let Some(key) = key else {
        return if *matcher == Matcher::Missing {
            selected
        } else {
            Vec::new()
        };
    };
    let find = |values: &[String]| {
        values
            .iter()
            .filter_map(|v| index.find_value(key, v))
            .collect::<Vec<_>>()
    };
    match matcher {
        Matcher::Exists => runs::intersect(&selected, index.key_runs(key)),
        Matcher::Missing => runs::subtract(&selected, index.key_runs(key)),
        Matcher::In(values) => with_any(index, &selected, &find(values)),
        Matcher::NotIn(values) => {
            let with_key = runs::intersect(&selected, index.key_runs(key));
            find(values).into_iter().fold(with_key, |rest, value| {
                runs::subtract(&rest, index.value_runs(value))
            })
        }
        Matcher::Contains(text) => {
            let needle = items::lower(text);
            with_any(
                index,
                &selected,
                &matching(index, key, |value| items::lower(value).contains(&*needle)),
            )
        }
        Matcher::HasItem(item) => {
            let finder = ItemFinder::new(item);
            with_any(
                index,
                &selected,
                &matching(index, key, |value| finder.is_in(value)),
            )
        }
    }
}

/// Values of `key` whose text satisfies `test`.
fn matching(index: &Index, key: KeyId, test: impl Fn(&str) -> bool + Sync) -> Vec<ValueId> {
    let values: Vec<ValueId> = index.values(key).into_iter().collect();
    values
        .into_par_iter()
        .with_min_len(MIN_PARALLEL)
        .filter(|&v| test(index.value_name(v)))
        .collect()
}

/// The part of `selected` with any of `values`.
fn with_any(index: &Index, selected: &[Run], values: &[ValueId]) -> Vec<Run> {
    let parts: Vec<Run> = values
        .par_iter()
        .with_min_len(MIN_PARALLEL)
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
            runs::count_overlap(&self.runs, std::iter::once(self.index.type_run(t)))
        })
    }

    /// Split by the values of `key`, listing at most `limit` values.
    #[must_use]
    pub fn breakdown(&self, key: &str, limit: usize) -> Breakdown {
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
        let mut counts = self.value_counts(key);
        let distinct = counts.len() as u64;
        keep_top(&mut counts, limit);
        let listed: u64 = counts.iter().map(|(_, n)| n).sum();
        Breakdown {
            total: self.total,
            missing: self.total - with_key,
            distinct,
            other: with_key - listed,
            values: counts
                .into_iter()
                .map(|(v, count)| ValueCount {
                    value: self.index.value_name(v).to_owned(),
                    count,
                })
                .collect(),
        }
    }

    /// Split by the items inside the values of `key`, for keys like `traffic_sign`.
    #[must_use]
    pub fn item_breakdown(&self, key: &str, limit: usize) -> ItemBreakdown {
        let key = self.index.find_key(key);
        let mut by_item: FxHashMap<&str, u64> = FxHashMap::default();
        for (value, count) in key.map(|key| self.value_counts(key)).unwrap_or_default() {
            // Every object has one value per key, so adding up over values counts no object twice.
            for item in items::split(self.index.value_name(value)) {
                *by_item.entry(item).or_default() += count;
            }
        }
        let distinct = by_item.len() as u64;
        let mut items: Vec<(&str, u64)> = by_item.into_iter().collect();
        items.sort_unstable_by_key(|&(item, n)| (Reverse(n), item));
        items.truncate(limit);
        ItemBreakdown {
            total: self.total,
            missing: self.total - key.map_or(0, |key| self.with_key(key)),
            distinct,
            items: items
                .into_iter()
                .map(|(item, count)| ValueCount {
                    value: item.to_owned(),
                    count,
                })
                .collect(),
        }
    }

    /// Cross table of the top values of two keys.
    #[must_use]
    pub fn matrix(&self, row_key: &str, column_key: &str, rows: usize, columns: usize) -> Matrix {
        let row_key = self.index.find_key(row_key);
        let column_key = self.index.find_key(column_key);
        let top = |key: Option<KeyId>, limit| {
            key.map(|key| self.top_values(key, limit))
                .unwrap_or_default()
        };
        let (row_values, column_values) = (top(row_key, rows), top(column_key, columns));

        let split = |part: &[Run]| -> Vec<u64> { self.split(part, column_key, &column_values) };
        let column_totals = split(&self.runs);
        let value_rows: Vec<Vec<u64>> = row_values
            .par_iter()
            .map(|&value| split(&runs::intersect(&self.runs, self.index.value_runs(value))))
            .collect();
        let missing = match row_key {
            Some(key) => split(&runs::subtract(&self.runs, self.index.key_runs(key))),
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

    /// The keys on the selected objects, at most `limit`.
    #[must_use]
    pub fn keys(&self, limit: usize) -> Keys {
        let mut counts: Vec<(KeyId, u64)> = self
            .index
            .keys()
            .par_iter()
            .with_min_len(MIN_PARALLEL)
            .map(|&key| (key, self.with_key(key)))
            .filter(|&(_, n)| n > 0)
            .collect();
        let distinct = counts.len() as u64;
        counts.sort_by_key(|&(_, n)| Reverse(n));
        counts.truncate(limit);
        let keys = counts
            .into_iter()
            .map(|(key, count)| KeyCount {
                count,
                ..key_count(self.index, key)
            })
            .collect();
        Keys {
            total: self.total,
            distinct,
            keys,
        }
    }

    fn with_key(&self, key: KeyId) -> u64 {
        runs::count_overlap(&self.runs, self.index.key_runs(key))
    }

    fn with_value(&self, value: ValueId) -> u64 {
        runs::count_overlap(&self.runs, self.index.value_runs(value))
    }

    /// All values of `key` that occur in the selection, in index order.
    fn value_counts(&self, key: KeyId) -> Vec<(ValueId, u64)> {
        let values: Vec<ValueId> = self.index.values(key).into_iter().collect();
        values
            .into_par_iter()
            .with_min_len(MIN_PARALLEL)
            .map(|value| (value, self.with_value(value)))
            .filter(|&(_, n)| n > 0)
            .collect()
    }

    /// The most frequent values of `key` in the selection. Stops as soon as the remaining values
    /// are too rare in the whole dataset to still make it into the list.
    fn top_values(&self, key: KeyId, limit: usize) -> Vec<ValueId> {
        let values: Vec<ValueId> = self.index.values(key).into_iter().collect();
        let mut top: Vec<(ValueId, u64)> = Vec::new();
        for step in values.chunks(VALUES_PER_STEP) {
            let weakest = if top.len() == limit {
                top.last().map_or(u64::MAX, |&(_, n)| n)
            } else {
                0
            };
            if self.index.value_count(step[0]) <= weakest {
                break;
            }
            top.par_extend(
                step.par_iter()
                    .with_min_len(MIN_PARALLEL)
                    .map(|&value| (value, self.with_value(value)))
                    .filter(|&(_, n)| n > 0),
            );
            keep_top(&mut top, limit);
        }
        top.into_iter().map(|(value, _)| value).collect()
    }

    /// Count the objects of `part` per value, then those with another value, then those without `key`.
    fn split(&self, part: &[Run], key: Option<KeyId>, values: &[ValueId]) -> Vec<u64> {
        let total = runs::total(part);
        let with_key = key.map_or(0, |key| runs::count_overlap(part, self.index.key_runs(key)));
        let mut counts: Vec<u64> = values
            .iter()
            .map(|&value| runs::count_overlap(part, self.index.value_runs(value)))
            .collect();
        let listed: u64 = counts.iter().sum();
        counts.extend([with_key - listed, total - with_key]);
        counts
    }

    fn buckets(&self, values: &[ValueId], counts: &[u64]) -> Vec<BucketCount> {
        let values = values.iter().map(|&v| Bucket::Value {
            value: self.index.value_name(v).to_owned(),
        });
        let buckets = values.chain([Bucket::Other, Bucket::Missing]);
        buckets
            .zip(counts)
            .map(|(bucket, &count)| BucketCount { bucket, count })
            .collect()
    }
}

/// Keep the `limit` highest counts, highest first. Equal counts stay in index order.
fn keep_top<T>(counts: &mut Vec<(T, u64)>, limit: usize) {
    counts.sort_by_key(|&(_, n)| Reverse(n));
    counts.truncate(limit);
}

fn key_count(index: &Index, key: KeyId) -> KeyCount {
    let count = index.key_count(key);
    KeyCount {
        key: index.key_name(key).to_owned(),
        count,
        count_all: count,
    }
}

/// Keys whose name contains `text`, ignoring case. An exact match comes first, then by frequency.
#[must_use]
pub fn search_keys(index: &Index, text: &str, limit: usize) -> Vec<KeyCount> {
    let needle = items::lower(text);
    let exact = index.find_key(text);
    let others = index
        .keys()
        .iter()
        .copied()
        .filter(|&key| Some(key) != exact);
    let others = others.filter(|&key| items::lower(index.key_name(key)).contains(&*needle));
    exact
        .into_iter()
        .chain(others)
        .take(limit)
        .map(|key| key_count(index, key))
        .collect()
}

/// Tags whose value contains `text`, ignoring case: of one key, or of all keys. Exact matches come
/// first, then by frequency.
#[must_use]
pub fn search_values(index: &Index, key: Option<&str>, text: &str, limit: usize) -> Vec<TagCount> {
    let needle = items::lower(text);
    let keys = match key {
        Some(name) => index.find_key(name).into_iter().collect(),
        None => index.keys().to_vec(),
    };
    let mut found: Vec<(KeyId, ValueId)> = keys
        .into_par_iter()
        .flat_map_iter(|key| {
            let mut hits = matching(index, key, |value| items::lower(value).contains(&*needle));
            // Values are in order of frequency, so later ones cannot make it into the result.
            let exact = index.find_value(key, text);
            hits.retain(|&hit| Some(hit) != exact);
            hits.truncate(limit);
            exact
                .into_iter()
                .chain(hits)
                .map(move |value| (key, value))
                .collect::<Vec<_>>()
        })
        .collect();
    found.sort_by_key(|&(_, value)| {
        (
            index.value_name(value) != text,
            Reverse(index.value_count(value)),
        )
    });
    found.truncate(limit);
    let tag = |(key, value)| TagCount {
        key: index.key_name(key).to_owned(),
        value: index.value_name(value).to_owned(),
        count: index.value_count(value),
    };
    found.into_iter().map(tag).collect()
}
