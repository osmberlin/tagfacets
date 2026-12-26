//! Build an index file from an OSM PBF file.
//!
//! 1. Read the PBF in parallel. Every distinct tag gets a temporary number, every tagged object
//!    becomes a list of such numbers. Equal lists within a block become one.
//! 2. Renumber the tags so that sorting puts similar objects next to each other, see [`Numbering`].
//! 3. Sort the objects of each type by their tag lists and collapse equal lists into groups.
//! 4. Walk the groups in order and write, per tag and per key, the runs of positions.

use std::borrow::Cow;
use std::hash::{BuildHasher, BuildHasherDefault};
use std::ops::Range;
use std::path::Path;
use std::time::Instant;

use anyhow::{Context, Result, ensure};
use hashbrown::HashTable;
use rayon::prelude::*;
use rustc_hash::{FxHashMap, FxHasher};

use crate::index::{self, Meta, PerType, Table};
use crate::runs::{ListSize, ListWriter, varint_len};

mod interner;
mod pbf;
use interner::{Interner, Tag, Tags};
use pbf::{Pbf, Unpacker};

/// Blocks decoded together before their objects are appended. Larger values only use more memory.
const BLOCKS_PER_STEP: usize = 128;
/// Tag lists that one thread groups at a time.
const LISTS_PER_CHUNK: usize = 1 << 18;

/// Build the index of `pbf` at `out`. Progress goes to `log`.
pub fn build(pbf: &Path, out: &Path, region: &str, mut log: impl FnMut(&str)) -> Result<Meta> {
    if let (Ok(input), Ok(output)) = (pbf.canonicalize(), out.canonicalize()) {
        ensure!(input != output, "the index would replace its own input {}", pbf.display());
    }
    let started = Instant::now();
    let mut step = |text: String| log(&format!("{:6.1} s  {text}", started.elapsed().as_secs_f64()));

    let Extract { objects, interner, seen, timestamp } = read_pbf(pbf)?;
    let tags: u64 = objects.iter().map(Objects::count_tags).sum();
    let tagged = PerType::from_fn(|t| objects[t as usize].count());
    let all_tagged = tagged.node + tagged.way + tagged.relation;
    ensure!(
        u32::try_from(all_tagged).is_ok(),
        "{all_tagged} tagged objects are more than one index can hold"
    );
    step(format!("read {all_tagged} tagged objects with {tags} tags"));

    let Numbering { final_number, mut keys, mut values, key_values } = Numbering::new(&interner.into_tags())?;
    step(format!("numbered {} tags of {} keys", values.counts.len(), keys.counts.len()));

    let mut groups = Groups::default();
    for mut objects in objects {
        objects.renumber(&final_number);
        groups.append(&objects);
    }
    drop(final_number);
    step(format!("sorted into {} distinct tag lists", groups.len()));

    let mut key_of_value = vec![0; values.counts.len()];
    for (key, range) in key_values.windows(2).enumerate() {
        key_of_value[range[0] as usize..range[1] as usize].fill(key as u32);
    }
    write_lists(&mut values, &groups, |tag| tag)?;
    write_lists(&mut keys, &groups, |tag| key_of_value[tag as usize])?;
    step(format!("made lists: {} MB values, {} MB keys", values.lists.len() >> 20, keys.lists.len() >> 20));

    let meta = Meta { region: region.to_owned(), timestamp, objects: seen, tagged, tags };
    index::write(out, &meta, &keys, &key_values, &values)?;
    step(format!("wrote {}", out.display()));
    Ok(meta)
}

/// Everything the index needs from the PBF. `objects` is in the order of [`ObjectType::ALL`].
struct Extract {
    objects: [Objects; 3],
    interner: Interner,
    seen: PerType,
    timestamp: Option<i64>,
}

/// Tag lists of many objects, stored back to back. Objects with equal lists can share one.
#[derive(Default)]
struct Objects {
    tags: Vec<u32>,
    /// End of each list in `tags`.
    ends: Vec<u32>,
    /// Number of objects with each list.
    sizes: Vec<u32>,
}

/// The distinct tag lists in their final order. Reading them in order is fast, which is not true for the
/// lists of the objects they come from.
///
/// They stay in the parts in which they were made. Joining them would need the memory twice.
#[derive(Default)]
struct Groups(Vec<GroupsPart>);

/// Neighbouring groups, their lists back to back.
#[derive(Default)]
struct GroupsPart {
    /// Final numbers, ascending within a group.
    tags: Vec<u32>,
    /// End of each group's list in `tags`.
    ends: Vec<u32>,
    /// Number of objects with exactly these tags.
    sizes: Vec<u32>,
}

fn read_pbf(path: &Path) -> Result<Extract> {
    let pbf = Pbf::open(path)?;
    let interner = Interner::default();
    let mut objects: [Objects; 3] = Default::default();
    let mut seen = [0u64; 3];
    for step in pbf.blocks.chunks(BLOCKS_PER_STEP) {
        let parts: Vec<([Objects; 3], [u64; 3])> = step
            .par_iter()
            .map_init(<(Unpacker, Vec<u8>)>::default, |(unpacker, buffer), blob| {
                read_block(pbf.unpack(blob.clone(), unpacker, buffer)?, &interner)
                    .with_context(|| format!("in the block at byte {}", blob.start))
            })
            .collect::<Result<_>>()
            .with_context(|| format!("reading {}", path.display()))?;
        for (part, part_seen) in parts {
            for (all, new) in objects.iter_mut().zip(part) {
                all.append(&new)?;
            }
            for (all, new) in seen.iter_mut().zip(part_seen) {
                *all += new;
            }
        }
    }
    let seen = PerType::from_fn(|t| seen[t as usize]);
    Ok(Extract { objects, interner, seen, timestamp: pbf.timestamp })
}

/// The tag lists of one PBF block, and how many objects of each type it has with and without tags.
fn read_block(block: &[u8], interner: &Interner) -> Result<([Objects; 3], [u64; 3])> {
    // Each distinct tag asks the interner only once: until then it has a number within the block.
    let mut local: FxHashMap<(u32, u32), u32> = FxHashMap::default();
    let mut distinct: Vec<((u32, u32), u32)> = Vec::new();
    let mut objects: [Objects; 3] = Default::default();
    // Lists by their content. Objects in one block are often alike, for example plain buildings.
    let mut lists: [HashTable<u32>; 3] = Default::default();
    let mut seen = [0u64; 3];
    let texts = pbf::read_block(block, |object_type, keys, values| {
        seen[object_type as usize] += 1;
        if keys.is_empty() {
            return;
        }
        let lists = &mut lists[object_type as usize];
        let objects = &mut objects[object_type as usize];
        let start = objects.tags.len();
        for (&key, &value) in keys.iter().zip(values) {
            let number = *local.entry((key, value)).or_insert_with(|| {
                distinct.push(((key, value), 0));
                distinct.len() as u32 - 1
            });
            objects.tags.push(number);
        }
        let new = &objects.tags[start..];
        let hash = |tags: &[u32]| BuildHasherDefault::<FxHasher>::default().hash_one(tags);
        if let Some(&list) = lists.find(hash(new), |&list| objects.tags_of(list) == new) {
            objects.sizes[list as usize] += 1;
            objects.tags.truncate(start);
        } else {
            let list = objects.len() as u32;
            let hash_of_new = hash(new);
            objects.ends.push(objects.tags.len() as u32);
            objects.sizes.push(1);
            lists.insert_unique(hash_of_new, list, |&list| hash(objects.tags_of(list)));
        }
    })?;
    // Broken UTF-8 becomes text here, so that everything after this compares the same text.
    let texts: Vec<Cow<str>> = texts.into_iter().map(String::from_utf8_lossy).collect();
    let known = |&((key, value), _): &((u32, u32), u32)| texts.len() > key.max(value) as usize;
    ensure!(distinct.iter().all(known), "a tag points to a missing text");

    // OSM allows a key once per object. If a file breaks that, the first one counts. Compares text,
    // because a careless writer may list the same text twice.
    let mut first_with_text: FxHashMap<&str, u32> = FxHashMap::default();
    let keys =
        distinct.iter().map(|&((key, _), _)| *first_with_text.entry(&texts[key as usize]).or_insert(key));
    let keys: Vec<u32> = keys.collect();
    for objects in &mut objects {
        objects.keep_first(|tag| keys[tag as usize]);
    }

    for objects in &objects {
        for (list, size) in objects.sizes.iter().enumerate() {
            for &tag in objects.tags_of(list as u32) {
                distinct[tag as usize].1 += size;
            }
        }
    }
    let numbers: Vec<u32> = distinct
        .iter()
        .map(|&((key, value), n)| {
            // Only repeated keys can leave a tag without any object.
            if n == 0 {
                0
            } else {
                interner.add(texts[key as usize].as_bytes(), texts[value as usize].as_bytes(), n)
            }
        })
        .collect();
    for tag in objects.iter_mut().flat_map(|o| &mut o.tags) {
        *tag = numbers[*tag as usize];
    }
    Ok((objects, seen))
}

impl Objects {
    /// Number of lists.
    fn len(&self) -> usize {
        self.ends.len()
    }

    /// Number of objects.
    fn count(&self) -> u64 {
        self.sizes.iter().map(|&size| u64::from(size)).sum()
    }

    /// Number of tags on all objects.
    fn count_tags(&self) -> u64 {
        let tags = |list: usize| self.tags_of(list as u32).len() as u64;
        self.sizes.iter().enumerate().map(|(list, &size)| tags(list) * u64::from(size)).sum()
    }

    fn append(&mut self, other: &Self) -> Result<()> {
        let base = u32::try_from(self.tags.len())?;
        base.checked_add(u32::try_from(other.tags.len())?)
            .context("more than 4 billion tags on one object type")?;
        self.tags.extend_from_slice(&other.tags);
        self.ends.extend(other.ends.iter().map(|end| base + end));
        self.sizes.extend_from_slice(&other.sizes);
        Ok(())
    }

    fn tags_of(&self, list: u32) -> &[u32] {
        let list = list as usize;
        let start = if list == 0 { 0 } else { self.ends[list - 1] };
        &self.tags[start as usize..self.ends[list] as usize]
    }

    /// Remove tags whose key, as `key_of` gives it, an earlier tag of the same list has.
    fn keep_first(&mut self, key_of: impl Fn(u32) -> u32) {
        let repeats = |before: &[u32], tag| before.iter().any(|&other| key_of(other) == key_of(tag));
        let clean = |tags: &[u32]| (1..tags.len()).all(|at| !repeats(&tags[..at], tags[at]));
        if (0..self.len() as u32).all(|list| clean(self.tags_of(list))) {
            return;
        }
        let mut kept = Self { sizes: std::mem::take(&mut self.sizes), ..Self::default() };
        for list in 0..self.len() as u32 {
            let start = kept.tags.len();
            for &tag in self.tags_of(list) {
                if !repeats(&kept.tags[start..], tag) {
                    kept.tags.push(tag);
                }
            }
            kept.ends.push(kept.tags.len() as u32);
        }
        *self = kept;
    }

    /// Replace temporary tag numbers by final ones and sort each list.
    fn renumber(&mut self, final_number: &[u32]) {
        let mut lists = Vec::with_capacity(self.ends.len());
        let mut rest = self.tags.as_mut_slice();
        let mut start = 0;
        for &end in &self.ends {
            let (list, tail) = rest.split_at_mut((end - start) as usize);
            lists.push(list);
            rest = tail;
            start = end;
        }
        lists.into_par_iter().for_each(|list| {
            for tag in &mut *list {
                *tag = final_number[*tag as usize];
            }
            list.sort_unstable();
        });
    }

    /// The lists in their final order. Next to each list are its first two tags.
    fn sorted(&self) -> Vec<(u64, u32)> {
        // The first two tags decide most comparisons. `+ 1` lets a missing second tag sort first.
        let mut order: Vec<(u64, u32)> = (0..self.len() as u32)
            .into_par_iter()
            .map(|list| {
                let tags = self.tags_of(list);
                let second = tags.get(1).map_or(0, |&tag| u64::from(tag) + 1);
                (u64::from(tags[0]) << 32 | second, list)
            })
            .collect();
        order.par_sort_unstable_by(|a, b| {
            a.0.cmp(&b.0).then_with(|| self.tags_of(a.1).cmp(self.tags_of(b.1)))
        });
        order
    }
}

impl Groups {
    /// Sort the lists, collapse equal ones and append them.
    fn append(&mut self, objects: &Objects) {
        let order = objects.sorted();
        let same =
            |a: &(u64, u32), b: &(u64, u32)| a.0 == b.0 && objects.tags_of(a.1) == objects.tags_of(b.1);
        let chunks = order.len().div_ceil(LISTS_PER_CHUNK);
        let parts = (0..chunks).into_par_iter().map(|chunk| {
            // A group belongs to the chunk in which it starts.
            let start_of_group = |mut at: usize| {
                while at > 0 && at < order.len() && same(&order[at - 1], &order[at]) {
                    at += 1;
                }
                at.min(order.len())
            };
            let from = start_of_group(chunk * LISTS_PER_CHUNK);
            let to = start_of_group((chunk + 1) * LISTS_PER_CHUNK);
            let mut part = GroupsPart::default();
            for group in order[from..to.max(from)].chunk_by(same) {
                part.tags.extend_from_slice(objects.tags_of(group[0].1));
                // Fits: all lists of `objects` together have fewer than 4 billion tags.
                part.ends.push(part.tags.len() as u32);
                part.sizes.push(group.iter().map(|&(_, list)| objects.sizes[list as usize]).sum());
            }
            part.tags.shrink_to_fit();
            part.ends.shrink_to_fit();
            part.sizes.shrink_to_fit();
            part
        });
        self.0.par_extend(parts);
    }

    /// Number of groups.
    fn len(&self) -> usize {
        self.0.iter().map(|part| part.sizes.len()).sum()
    }

    /// Every group in order: its tags and its size.
    fn iter(&self) -> impl Iterator<Item = (&[u32], u32)> {
        self.0.iter().flat_map(|part| {
            let starts = std::iter::once(0).chain(part.ends.iter().copied());
            let ranges = starts.zip(&part.ends).map(|(start, &end)| start as usize..end as usize);
            ranges.zip(&part.sizes).map(|(range, &size)| (&part.tags[range], size))
        })
    }
}

/// Final numbers for keys and values, with everything the index stores about them but their lists.
///
/// Keys whose values repeat a lot (`highway`) come before keys with mostly unique values (`name`).
/// Sorting objects by these numbers then gives fewer and longer runs than sorting by plain tag
/// frequency. Decision: `docs/decisions/0002-object-order.md`.
struct Numbering {
    /// Temporary number → final number.
    final_number: Vec<u32>,
    keys: Table,
    values: Table,
    key_values: Vec<u32>,
}

impl Numbering {
    fn new(tags: &Tags) -> Result<Self> {
        let mut by_key: FxHashMap<&[u8], (u64, Vec<Tag>)> = FxHashMap::default();
        for tag in tags.iter() {
            let (objects, values) = by_key.entry(tag.key).or_default();
            *objects += u64::from(tag.count);
            values.push(tag);
        }
        let mut by_key: Vec<_> = by_key.into_iter().map(|(key, (n, values))| (key, n, values)).collect();
        by_key.sort_unstable_by(|(key_a, n_a, a), (key_b, n_b, b)| {
            // Compares n / len without rounding.
            let (a, b) = (u128::from(*n_a) * b.len() as u128, u128::from(*n_b) * a.len() as u128);
            b.cmp(&a).then_with(|| key_a.cmp(key_b))
        });
        by_key.par_iter_mut().for_each(|(_, _, values)| {
            values.sort_unstable_by(|a, b| b.count.cmp(&a.count).then_with(|| a.value.cmp(b.value)));
        });

        let mut keys = Table::default();
        let mut values = Table::default();
        let mut final_number = vec![0; tags.number_bound()];
        let mut key_values = vec![0];
        keys.name_offsets.push(0);
        values.name_offsets.push(0);
        for (key, n, key_tags) in &by_key {
            keys.add(key, u32::try_from(*n)?)?;
            for tag in key_tags {
                final_number[tag.number as usize] = values.counts.len() as u32;
                values.add(tag.value, tag.count)?;
            }
            key_values.push(u32::try_from(values.counts.len())?);
        }
        keys.sort_by_name(&[0, by_key.len() as u32]);
        values.sort_by_name(&key_values);
        Ok(Self { final_number, keys, values, key_values })
    }
}

impl Table {
    fn add(&mut self, name: &[u8], count: u32) -> Result<()> {
        self.names.extend_from_slice(name);
        self.name_offsets.push(u32::try_from(self.names.len()).context("names take more than 4 GB")?);
        self.counts.push(count);
        Ok(())
    }

    fn name(&self, i: u32) -> &[u8] {
        &self.names[self.name_offsets[i as usize] as usize..self.name_offsets[i as usize + 1] as usize]
    }

    /// Fill `by_name`, sorting within each range between two neighbours of `borders`.
    fn sort_by_name(&mut self, borders: &[u32]) {
        let mut by_name: Vec<u32> = (0..self.counts.len() as u32).collect();
        for range in borders.windows(2) {
            by_name[range[0] as usize..range[1] as usize]
                .par_sort_unstable_by(|&a, &b| self.name(a).cmp(self.name(b)));
        }
        self.by_name = by_name;
    }
}

/// Fill the position lists of `table`. `entry_of` gives the entry of `table` that a tag belongs to.
/// It must not decrease with rising tag numbers.
fn write_lists(table: &mut Table, groups: &Groups, entry_of: impl Fn(u32) -> u32 + Sync) -> Result<()> {
    let borders = split_work(table.counts.len(), groups, &entry_of);
    let parts: Vec<Lists> =
        borders.par_windows(2).map(|range| Lists::new(range[0]..range[1], groups, &entry_of)).collect();

    table.list_offsets = Vec::with_capacity(table.counts.len() + 1);
    table.list_offsets.push(0);
    table.lists = Vec::with_capacity(parts.iter().map(|part| part.bytes.len()).sum());
    let mut counts = table.counts.as_slice();
    for part in parts {
        let expected;
        (expected, counts) = counts.split_at(part.counts.len());
        ensure!(part.counts == expected, "the lists do not match the counted tags");
        for end in part.ends {
            let end = u32::try_from(table.lists.len() + end).context("position lists take more than 4 GB")?;
            table.list_offsets.push(end);
        }
        table.lists.extend_from_slice(&part.bytes);
    }
    Ok(())
}

/// Borders between ranges of entries that take about the same time to write.
fn split_work(entries: usize, groups: &Groups, entry_of: impl Fn(u32) -> u32) -> Vec<u32> {
    // Every range reads all groups, so there should not be many more than threads.
    let ranges = rayon::current_num_threads() * 2;
    let mut sample: Vec<u32> =
        groups.0.iter().flat_map(|part| &part.tags).step_by(1009).map(|&tag| entry_of(tag)).collect();
    sample.sort_unstable();
    let mut borders = vec![0];
    borders.extend((1..ranges).filter_map(|i| sample.get(i * sample.len() / ranges)));
    borders.push(entries as u32);
    borders.dedup();
    borders
}

/// The lists of some neighbouring entries of a table.
struct Lists {
    bytes: Vec<u8>,
    /// End of each entry's list in `bytes`.
    ends: Vec<usize>,
    /// Positions in each list.
    counts: Vec<u32>,
}

impl Lists {
    /// Reads the groups twice: once to measure the lists and once to write them in place.
    fn new(range: Range<u32>, groups: &Groups, entry_of: impl Fn(u32) -> u32) -> Self {
        let mut sizes = vec![ListSize::default(); range.len()];
        let mut counts = vec![0u32; range.len()];
        each_run(&range, groups, &entry_of, |entry, gap, len| {
            sizes[entry].runs += 1;
            sizes[entry].bytes += (varint_len(gap) + varint_len(len)) as u32;
            counts[entry] += len;
        });
        let mut end = 0;
        let ends: Vec<usize> = sizes
            .iter()
            .map(|size| {
                end += size.stored();
                end
            })
            .collect();
        let mut bytes = vec![0u8; end];
        let start_of = |entry: usize| if entry == 0 { 0 } else { ends[entry - 1] };
        let mut writers: Vec<ListWriter> = Vec::with_capacity(sizes.len());
        for (entry, &size) in sizes.iter().enumerate() {
            writers.push(ListWriter::new(size, &mut bytes[start_of(entry)..]));
        }
        each_run(&range, groups, &entry_of, |entry, gap, len| {
            writers[entry].push(gap, len, &mut bytes[start_of(entry)..]);
        });
        Self { bytes, ends, counts }
    }
}

/// Call `emit(entry - range.start, gap, length)` for every run of the entries in `range`. Runs of
/// one entry come in position order.
fn each_run(
    range: &Range<u32>,
    groups: &Groups,
    entry_of: impl Fn(u32) -> u32,
    mut emit: impl FnMut(usize, u32, u32),
) {
    /// The run an entry is in. `before` is where its previous run ended.
    #[derive(Clone, Copy, Default)]
    struct Open {
        before: u32,
        start: u32,
        end: u32,
    }
    let mut open = vec![Open::default(); range.len()];
    let mut position = 0;
    // Faster than a `for` loop, because the iterator walks through parts.
    groups.iter().for_each(|(tags, size)| {
        let entries = tags.iter().map(|&tag| entry_of(tag));
        for entry in entries.skip_while(|&entry| entry < range.start).take_while(|&entry| entry < range.end) {
            let entry = (entry - range.start) as usize;
            let run = &mut open[entry];
            if run.end != position || run.start == run.end {
                if run.start != run.end {
                    emit(entry, run.start - run.before, run.end - run.start);
                    run.before = run.end;
                }
                run.start = position;
            }
            run.end = position + size;
        }
        position += size;
    });
    for (entry, run) in open.iter().enumerate().filter(|(_, run)| run.start != run.end) {
        emit(entry, run.start - run.before, run.end - run.start);
    }
}
