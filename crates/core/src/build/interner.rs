//! Gives every distinct tag a number, from many threads at once.

use std::hash::{BuildHasher, BuildHasherDefault};
use std::sync::{Mutex, PoisonError};

use hashbrown::HashTable;
use rustc_hash::FxHasher;

const SHARD_BITS: u32 = 6;
const SHARDS: usize = 1 << SHARD_BITS;

/// Distinct tags with their number of objects, spread over shards that are locked one at a time.
pub(super) struct Interner {
    shards: Vec<Mutex<Shard>>,
}

#[derive(Default)]
struct Shard {
    table: HashTable<u32>,
    entries: Vec<Entry>,
    text: Vec<u8>,
}

struct Entry {
    start: u32,
    key_len: u32,
    value_len: u32,
    count: u32,
}

/// One distinct tag.
pub(super) struct Tag<'a> {
    /// The number that [`Interner::add`] returned.
    pub number: u32,
    pub key: &'a [u8],
    pub value: &'a [u8],
    pub count: u32,
}

impl Shard {
    fn tag(&self, at: u32) -> (&[u8], &[u8]) {
        let entry = &self.entries[at as usize];
        let text = &self.text[entry.start as usize..][..(entry.key_len + entry.value_len) as usize];
        text.split_at(entry.key_len as usize)
    }
}

fn hash(key: &[u8], value: &[u8]) -> u64 {
    BuildHasherDefault::<FxHasher>::default().hash_one((key, value))
}

impl Default for Interner {
    fn default() -> Self {
        Self {
            shards: (0..SHARDS).map(|_| Mutex::default()).collect(),
        }
    }
}

impl Interner {
    /// Count `n` more objects with this tag and return its number.
    ///
    /// Numbers have gaps and depend on thread timing, so they must not reach the index file.
    pub fn add(&self, key: &[u8], value: &[u8], n: u32) -> u32 {
        let hash = hash(key, value);
        // The table uses the top and bottom bits, so take the shard from the middle.
        let shard_number = (hash >> 32) as usize % SHARDS;
        let mut guard = self.shards[shard_number]
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        let shard = &mut *guard;
        let found = shard
            .table
            .find(hash, |&at| shard.tag(at) == (key, value))
            .copied();
        let at = found.unwrap_or_else(|| {
            let at = shard.entries.len() as u32;
            let start =
                u32::try_from(shard.text.len()).expect("under 4 GB of distinct tags per shard");
            shard.text.extend_from_slice(key);
            shard.text.extend_from_slice(value);
            let (key_len, value_len) = (key.len() as u32, value.len() as u32);
            shard.entries.push(Entry {
                start,
                key_len,
                value_len,
                count: 0,
            });
            let Shard {
                table,
                entries,
                text,
            } = shard;
            table.insert_unique(hash, at, |&other| {
                let e = &entries[other as usize];
                let (k, v) = text[e.start as usize..][..(e.key_len + e.value_len) as usize]
                    .split_at(e.key_len as usize);
                self::hash(k, v)
            });
            at
        });
        shard.entries[at as usize].count += n;
        at << SHARD_BITS | shard_number as u32
    }

    /// End the counting phase and give access to all tags.
    pub fn into_tags(self) -> Tags {
        Tags(
            self.shards
                .into_iter()
                .map(|s| s.into_inner().unwrap_or_else(PoisonError::into_inner))
                .collect(),
        )
    }
}

/// All distinct tags after counting.
pub(super) struct Tags(Vec<Shard>);

impl Tags {
    /// Every tag, in no meaningful order.
    pub fn iter(&self) -> impl Iterator<Item = Tag<'_>> {
        self.0.iter().enumerate().flat_map(|(shard_number, shard)| {
            shard.entries.iter().enumerate().map(move |(at, entry)| {
                let (key, value) = shard.tag(at as u32);
                Tag {
                    number: (at as u32) << SHARD_BITS | shard_number as u32,
                    key,
                    value,
                    count: entry.count,
                }
            })
        })
    }

    /// One more than the highest number.
    pub fn number_bound(&self) -> usize {
        self.0.iter().map(|s| s.entries.len()).max().unwrap_or(0) << SHARD_BITS
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_equal_tags_together_and_keeps_similar_ones_apart() {
        let interner = Interner::default();
        let a = interner.add(b"ab", b"c", 2);
        let b = interner.add(b"a", b"bc", 1);
        assert_ne!(a, b);
        assert_eq!(interner.add(b"ab", b"c", 3), a);
        for i in 0..5000 {
            interner.add(b"n", format!("{i}").as_bytes(), 1);
        }
        let tags = interner.into_tags();
        assert_eq!(tags.iter().count(), 5002);
        let found = tags.iter().find(|t| t.number == a).unwrap();
        assert_eq!(
            (found.key, found.value, found.count),
            (&b"ab"[..], &b"c"[..], 5)
        );
        assert!(
            tags.iter()
                .all(|t| (t.number as usize) < tags.number_bound())
        );
    }
}
