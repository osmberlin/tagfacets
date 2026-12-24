//! Build an index file from an OSM PBF file.
//!
//! 1. Read the PBF in parallel. Every distinct tag gets a temporary number, every tagged object
//!    becomes a list of such numbers.
//! 2. Renumber the tags so that sorting puts similar objects next to each other, see [`Numbering`].
//! 3. Sort the objects of each type by their tag lists and collapse equal lists into groups.
//! 4. Walk the groups in order and write, per tag and per key, the runs of positions.

use std::borrow::Cow;
use std::path::Path;
use std::time::Instant;

use anyhow::{Context, Result, anyhow, ensure};
use osmpbf::{BlobDecode, BlobType, ByteOffset, Mmap, PrimitiveBlock};
use rayon::prelude::*;
use rustc_hash::FxHashMap;

use crate::index::{self, Meta, PerType, Table};
use crate::object::ObjectType;
use crate::runs::{varint_len, write_varint};

mod interner;
use interner::{Interner, Tag, Tags};

/// Blobs decoded together before their objects are appended. Larger values only use more memory.
const BLOBS_PER_STEP: usize = 64;

/// Build the index of `pbf` at `out`. Progress goes to `log`.
pub fn build(pbf: &Path, out: &Path, region: &str, mut log: impl FnMut(&str)) -> Result<Meta> {
    if let (Ok(input), Ok(output)) = (pbf.canonicalize(), out.canonicalize()) {
        ensure!(input != output, "the index would replace its own input {}", pbf.display());
    }
    let started = Instant::now();
    let mut step = |text: String| log(&format!("{:6.1} s  {text}", started.elapsed().as_secs_f64()));

    let Extract { mut objects, interner, seen, timestamp } = read_pbf(pbf)?;
    let tags: u64 = objects.iter().map(|o| o.tags.len() as u64).sum();
    let tagged = PerType::from_fn(|t| objects[t as usize].len() as u64);
    let all_tagged = tagged.node + tagged.way + tagged.relation;
    ensure!(
        u32::try_from(all_tagged).is_ok(),
        "{all_tagged} tagged objects are more than one index can hold"
    );
    step(format!("read {all_tagged} tagged objects with {tags} tags"));

    let Numbering { final_number, mut keys, mut values, key_values } = Numbering::new(&interner.into_tags())?;
    step(format!("numbered {} tags of {} keys", values.counts.len(), keys.counts.len()));

    let mut groups = Vec::new();
    for objects in &mut objects {
        objects.renumber(&final_number);
        groups.push(objects.sorted_groups());
    }
    drop(final_number);
    step(format!("sorted into {} distinct tag lists", groups.iter().map(Vec::len).sum::<usize>()));

    let groups = || {
        let by_type = objects.iter().zip(&groups);
        by_type.flat_map(|(objects, groups)| groups.iter().map(|g| (objects.tags_of(g.object), g.size)))
    };
    let mut key_of_value = vec![0; values.counts.len()];
    for (key, range) in key_values.windows(2).enumerate() {
        key_of_value[range[0] as usize..range[1] as usize].fill(key as u32);
    }
    let key_of = |tag: u32| key_of_value[tag as usize];
    write_lists(&mut values, || groups().map(|(tags, size)| (tags.iter().copied(), size)))?;
    write_lists(&mut keys, || groups().map(|(tags, size)| (tags.iter().map(|&tag| key_of(tag)), size)))?;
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

/// Tag lists of many objects, stored back to back.
#[derive(Default)]
struct Objects {
    tags: Vec<u32>,
    /// End of each object's list in `tags`.
    ends: Vec<u32>,
}

/// Objects with exactly the same tags.
struct Group {
    /// Any one of them.
    object: u32,
    size: u32,
}

fn read_pbf(path: &Path) -> Result<Extract> {
    // SAFETY: The PBF is only read. Changing it during the build would at worst give decode errors.
    let map = unsafe { Mmap::from_path(path) }.with_context(|| format!("opening {}", path.display()))?;
    let mut timestamp = None;
    let mut blobs: Vec<ByteOffset> = Vec::new();
    for blob in map.blob_iter() {
        let blob = blob.with_context(|| format!("reading {}", path.display()))?;
        match blob.get_type() {
            BlobType::OsmHeader => {
                if let BlobDecode::OsmHeader(header) = blob.decode()? {
                    timestamp = header.osmosis_replication_timestamp();
                    ensure!(
                        !header.required_features().iter().any(|f| f == "HistoricalInformation"),
                        "{} holds the history of objects. Extract one point in time first, for example \
                         with `osmium time-filter`",
                        path.display()
                    );
                }
            }
            BlobType::OsmData => blobs.push(blob.offset()),
            BlobType::Unknown(_) => {}
        }
    }
    ensure!(!blobs.is_empty(), "{} holds no OSM data", path.display());

    let interner = Interner::default();
    let mut objects: [Objects; 3] = Default::default();
    let mut seen = [0u64; 3];
    for step in blobs.chunks(BLOBS_PER_STEP) {
        let parts: Vec<([Objects; 3], [u64; 3])> = step
            .par_iter()
            .map(|&offset| Ok(read_block(&decode(&map, offset)?, &interner)))
            .collect::<Result<_>>()?;
        for (part, part_seen) in parts {
            for (all, new) in objects.iter_mut().zip(part) {
                all.append(&new)?;
            }
            for (all, new) in seen.iter_mut().zip(part_seen) {
                *all += new;
            }
        }
    }
    Ok(Extract { objects, interner, seen: PerType::from_fn(|t| seen[t as usize]), timestamp })
}

fn decode(map: &Mmap, offset: ByteOffset) -> Result<PrimitiveBlock> {
    let mut reader = map.blob_iter();
    reader.seek(offset);
    let blob = reader.next().ok_or_else(|| anyhow!("no blob at {offset:?}"))??;
    match blob.decode().with_context(|| format!("decoding the blob at {offset:?}"))? {
        BlobDecode::OsmData(block) => Ok(block),
        _ => Err(anyhow!("the blob at {offset:?} holds no OSM data")),
    }
}

/// Collects the tag lists of one PBF block. Each distinct tag asks the interner only once.
struct BlockReader<'a> {
    strings: &'a [Cow<'a, str>],
    /// (key, value) in the block's string table → number within the block.
    local: FxHashMap<(u32, u32), u32>,
    /// By number within the block: the tag and how often it occurs.
    distinct: Vec<((u32, u32), u32)>,
    objects: [Objects; 3],
    /// Keys of the current object.
    keys: Vec<&'a str>,
}

impl BlockReader<'_> {
    fn add(&mut self, object_type: ObjectType, tags: impl Iterator<Item = (u32, u32)>) {
        self.keys.clear();
        let objects = &mut self.objects[object_type as usize];
        for (key, value) in tags {
            let (Some(name), Some(_)) = (self.strings.get(key as usize), self.strings.get(value as usize))
            else {
                continue;
            };
            // OSM allows a key once per object. If a file breaks that, the first one counts. Compares
            // text, because a careless writer may list the same string twice.
            if self.keys.contains(&&**name) {
                continue;
            }
            self.keys.push(name);
            let number = *self.local.entry((key, value)).or_insert_with(|| {
                self.distinct.push(((key, value), 0));
                self.distinct.len() as u32 - 1
            });
            self.distinct[number as usize].1 += 1;
            objects.tags.push(number);
        }
        if !self.keys.is_empty() {
            objects.ends.push(objects.tags.len() as u32);
        }
    }
}

fn read_block(block: &PrimitiveBlock, interner: &Interner) -> ([Objects; 3], [u64; 3]) {
    // Broken UTF-8 becomes text here, so that everything after this compares the same text.
    let strings: Vec<Cow<str>> = block.raw_stringtable().iter().map(|s| String::from_utf8_lossy(s)).collect();
    let mut reader = BlockReader {
        strings: &strings,
        local: FxHashMap::default(),
        distinct: Vec::new(),
        objects: Default::default(),
        keys: Vec::new(),
    };
    let mut seen = [0u64; 3];
    for group in block.groups() {
        for node in group.dense_nodes() {
            seen[0] += 1;
            reader
                .add(ObjectType::Node, node.raw_tags().map(|(k, v)| (k.cast_unsigned(), v.cast_unsigned())));
        }
        for node in group.nodes() {
            seen[0] += 1;
            reader.add(ObjectType::Node, node.raw_tags());
        }
        for way in group.ways() {
            seen[1] += 1;
            reader.add(ObjectType::Way, way.raw_tags());
        }
        for relation in group.relations() {
            seen[2] += 1;
            reader.add(ObjectType::Relation, relation.raw_tags());
        }
    }
    let BlockReader { strings, distinct, mut objects, .. } = reader;
    let numbers: Vec<u32> = distinct
        .iter()
        .map(|&((key, value), n)| {
            interner.add(strings[key as usize].as_bytes(), strings[value as usize].as_bytes(), n)
        })
        .collect();
    for tag in objects.iter_mut().flat_map(|o| &mut o.tags) {
        *tag = numbers[*tag as usize];
    }
    (objects, seen)
}

impl Objects {
    fn len(&self) -> usize {
        self.ends.len()
    }

    fn append(&mut self, other: &Self) -> Result<()> {
        let base = u32::try_from(self.tags.len())?;
        base.checked_add(u32::try_from(other.tags.len())?)
            .context("more than 4 billion tags on one object type")?;
        self.tags.extend_from_slice(&other.tags);
        self.ends.extend(other.ends.iter().map(|end| base + end));
        Ok(())
    }

    fn tags_of(&self, object: u32) -> &[u32] {
        let object = object as usize;
        let start = if object == 0 { 0 } else { self.ends[object - 1] };
        &self.tags[start as usize..self.ends[object] as usize]
    }

    /// Replace temporary tag numbers by final ones and sort each object's list.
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

    /// Order the objects by their tag lists and collapse equal lists.
    fn sorted_groups(&self) -> Vec<Group> {
        // The first two tags decide most comparisons, so keep them next to the object number.
        // `+ 1` lets a missing second tag sort first.
        let mut order: Vec<(u64, u32)> = (0..self.len() as u32)
            .into_par_iter()
            .map(|object| {
                let tags = self.tags_of(object);
                let second = tags.get(1).map_or(0, |&tag| u64::from(tag) + 1);
                (u64::from(tags[0]) << 32 | second, object)
            })
            .collect();
        order.par_sort_unstable_by(|a, b| {
            a.0.cmp(&b.0).then_with(|| self.tags_of(a.1).cmp(self.tags_of(b.1)))
        });
        let mut groups: Vec<Group> = Vec::new();
        for same_start in order.chunk_by(|a, b| a.0 == b.0) {
            for same in same_start.chunk_by(|a, b| self.tags_of(a.1) == self.tags_of(b.1)) {
                groups.push(Group { object: same[0].1, size: same.len() as u32 });
            }
        }
        groups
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

/// Fill the position lists of `table`. `groups` gives, in position order, the entries of `table`
/// that a group of objects carries and the size of the group. It runs twice: once to measure the
/// lists and once to write them in place.
fn write_lists<G, E>(table: &mut Table, groups: impl Fn() -> G) -> Result<()>
where
    G: Iterator<Item = (E, u32)>,
    E: Iterator<Item = u32>,
{
    let entries = table.counts.len();
    let mut sizes = vec![0u32; entries];
    let mut counts = vec![0u32; entries];
    each_run(entries, groups(), |entry, gap, len| {
        sizes[entry] += (varint_len(gap) + varint_len(len)) as u32;
        counts[entry] += len;
    });
    ensure!(counts == table.counts, "the lists do not match the counted tags");
    drop(counts);

    let mut offsets = Vec::with_capacity(entries + 1);
    offsets.push(0u32);
    let mut end = 0u32;
    for size in sizes {
        end = end.checked_add(size).context("position lists take more than 4 GB")?;
        offsets.push(end);
    }
    let mut lists = vec![0u8; end as usize];
    let mut next = offsets.clone();
    each_run(entries, groups(), |entry, gap, len| {
        for number in [gap, len] {
            next[entry] += write_varint(number, &mut lists[next[entry] as usize..]) as u32;
        }
    });
    table.lists = lists;
    table.list_offsets = offsets;
    Ok(())
}

/// Call `emit(entry, gap, length)` for every run. Runs of one entry come in position order.
fn each_run<E: Iterator<Item = u32>>(
    entries: usize,
    groups: impl Iterator<Item = (E, u32)>,
    mut emit: impl FnMut(usize, u32, u32),
) {
    /// The run an entry is in. `before` is where its previous run ended.
    #[derive(Clone, Copy, Default)]
    struct Open {
        before: u32,
        start: u32,
        end: u32,
    }
    let mut open = vec![Open::default(); entries];
    let mut position = 0;
    for (group, size) in groups {
        for entry in group {
            let run = &mut open[entry as usize];
            if run.end != position || run.start == run.end {
                if run.start != run.end {
                    emit(entry as usize, run.start - run.before, run.end - run.start);
                    run.before = run.end;
                }
                run.start = position;
            }
            run.end = position + size;
        }
        position += size;
    }
    for (entry, run) in open.iter().enumerate().filter(|(_, run)| run.start != run.end) {
        emit(entry, run.start - run.before, run.end - run.start);
    }
}
