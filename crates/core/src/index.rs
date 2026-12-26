//! The index file: layout and read access.
//!
//! The file starts with a fixed header (magic, format version, checksum, section table) followed by
//! the sections, each aligned to 8 bytes. All numbers are little-endian. It is memory-mapped, so opening
//! is instant and the operating system keeps only the parts in memory that queries touch.
//!
//! The values of a key have consecutive numbers, most frequent first, so queries for the top N can
//! stop early. How keys are numbered only matters for the file size, see [`crate::build`].

use std::fs::File;
use std::io::{self, Write};
use std::ops::Range;
use std::path::Path;

use anyhow::{Context, Result, bail, ensure};
use memmap2::Mmap;
use serde::{Deserialize, Serialize};

use crate::object::ObjectType;
use crate::runs::{List, Run};

#[cfg(target_endian = "big")]
compile_error!("the index file is read in place and needs a little-endian machine");

const MAGIC: [u8; 8] = *b"TAGFACET";
/// Raised whenever the layout changes. Old files must be rebuilt.
pub const FORMAT_VERSION: u32 = 3;
/// The checksum covers everything from here on: the section table and the sections.
const CHECKED_FROM: usize = 24;
const HEADER_LEN: usize = CHECKED_FROM + Section::COUNT * 16;

/// The parts of the file, in file order.
#[derive(Clone, Copy, Debug)]
enum Section {
    Meta,
    KeyNames,
    KeyNameOffsets,
    KeysByName,
    KeyCounts,
    KeyLists,
    KeyListOffsets,
    /// First value of each key, plus one closing entry.
    KeyValues,
    ValueNames,
    ValueNameOffsets,
    /// Per key: its value ids sorted by name.
    ValuesByName,
    ValueCounts,
    ValueLists,
    ValueListOffsets,
}

impl Section {
    const COUNT: usize = 14;
}

/// What a dataset is and how many objects it holds.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "schema", derive(schemars::JsonSchema))]
pub struct Meta {
    /// Region the data covers, for example `germany`.
    pub region: String,
    /// Time of the OSM data in seconds since 1970, if the PBF states it.
    pub timestamp: Option<i64>,
    /// Objects by type.
    pub objects: PerType,
    /// Objects with at least one tag, by type.
    pub tagged: PerType,
    /// Number of tags on all objects.
    pub tags: u64,
}

/// One number per object type.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "schema", derive(schemars::JsonSchema))]
pub struct PerType {
    /// Nodes.
    pub node: u64,
    /// Ways.
    pub way: u64,
    /// Relations.
    pub relation: u64,
}

impl PerType {
    /// Build from a function of the type.
    pub fn from_fn(mut f: impl FnMut(ObjectType) -> u64) -> Self {
        Self { node: f(ObjectType::Node), way: f(ObjectType::Way), relation: f(ObjectType::Relation) }
    }

    /// The number for `object_type`.
    #[must_use]
    pub fn get(&self, object_type: ObjectType) -> u64 {
        match object_type {
            ObjectType::Node => self.node,
            ObjectType::Way => self.way,
            ObjectType::Relation => self.relation,
        }
    }
}

/// Names, counts and position lists of either all keys or all values, ready to be written.
#[derive(Debug, Default)]
pub(crate) struct Table {
    pub names: Vec<u8>,
    pub name_offsets: Vec<u32>,
    /// Ids sorted by name (for values: within each key).
    pub by_name: Vec<u32>,
    pub counts: Vec<u32>,
    pub lists: Vec<u8>,
    pub list_offsets: Vec<u32>,
}

/// Write an index file. `key_values` holds the first value id of each key plus a closing entry.
pub(crate) fn write(
    path: &Path,
    meta: &Meta,
    keys: &Table,
    key_values: &[u32],
    values: &Table,
) -> Result<()> {
    let meta = serde_json::to_vec(meta)?;
    let sections: [&[u8]; Section::COUNT] = [
        &meta,
        &keys.names,
        bytemuck::cast_slice(&keys.name_offsets),
        bytemuck::cast_slice(&keys.by_name),
        bytemuck::cast_slice(&keys.counts),
        &keys.lists,
        bytemuck::cast_slice(&keys.list_offsets),
        bytemuck::cast_slice(key_values),
        &values.names,
        bytemuck::cast_slice(&values.name_offsets),
        bytemuck::cast_slice(&values.by_name),
        bytemuck::cast_slice(&values.counts),
        &values.lists,
        bytemuck::cast_slice(&values.list_offsets),
    ];

    // Write next to the target and rename, so that a server never sees a half-written index.
    let partial = path.with_extension("partial");
    let mut out = io::BufWriter::new(
        File::create(&partial).with_context(|| format!("creating {}", partial.display()))?,
    );
    let mut table = Vec::new();
    let mut offset = HEADER_LEN;
    for section in sections {
        table.extend_from_slice(&(offset as u64).to_le_bytes());
        table.extend_from_slice(&(section.len() as u64).to_le_bytes());
        offset += section.len().next_multiple_of(8);
    }
    let padding = |section: &[u8]| &[0; 8][..section.len().next_multiple_of(8) - section.len()];
    let mut checksum = crc32fast::Hasher::new();
    checksum.update(&table);
    for section in sections {
        checksum.update(section);
        checksum.update(padding(section));
    }
    out.write_all(&MAGIC)?;
    out.write_all(&FORMAT_VERSION.to_le_bytes())?;
    out.write_all(&(Section::COUNT as u32).to_le_bytes())?;
    out.write_all(&u64::from(checksum.finalize()).to_le_bytes())?;
    out.write_all(&table)?;
    for section in sections {
        out.write_all(section)?;
        out.write_all(padding(section))?;
    }
    out.into_inner().map_err(io::IntoInnerError::into_error)?.sync_all()?;
    std::fs::rename(&partial, path).with_context(|| format!("writing {}", path.display()))
}

/// Number of a key.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct KeyId(u32);

/// Number of a value, unique across keys. Within a key, lower numbers are more frequent.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct ValueId(u32);

/// An open index file.
#[derive(Debug)]
pub struct Index {
    map: Mmap,
    sections: [Range<usize>; Section::COUNT],
    meta: Meta,
    keys_by_count: Vec<KeyId>,
}

impl Index {
    /// Open an index file. Checks the parts that every query relies on, but does not read the whole
    /// file. To find damage anywhere in it, call [`Index::verify`].
    pub fn open(path: &Path) -> Result<Self> {
        let file = File::open(path).with_context(|| format!("opening {}", path.display()))?;
        // SAFETY: Index files are never changed in place: `write` creates a new file and renames
        // it over the old one, which leaves existing mappings untouched.
        let map = unsafe { Mmap::map(&file) }.with_context(|| format!("mapping {}", path.display()))?;
        Self::from_map(map).with_context(|| format!("{} is not a usable index", path.display()))
    }

    fn from_map(map: Mmap) -> Result<Self> {
        ensure!(map.len() >= HEADER_LEN && map[..8] == MAGIC, "this is not a tagfacets index file");
        let version = u32::from_le_bytes(map[8..12].try_into()?);
        if version != FORMAT_VERSION {
            bail!("format version {version}, but this program reads {FORMAT_VERSION}: rebuild the index");
        }
        let mut sections = std::array::from_fn(|_| 0..0);
        for (i, section) in sections.iter_mut().enumerate() {
            let at = CHECKED_FROM + i * 16;
            let start = usize::try_from(u64::from_le_bytes(map[at..at + 8].try_into()?))?;
            let len = usize::try_from(u64::from_le_bytes(map[at + 8..at + 16].try_into()?))?;
            let end = start.checked_add(len).filter(|&end| end <= map.len());
            *section = start..end.context("the file is cut off")?;
            ensure!(start.is_multiple_of(8), "section {i} is not aligned");
        }
        let meta = serde_json::from_slice(&map[sections[Section::Meta as usize].clone()])?;
        let mut index = Self { map, sections, meta, keys_by_count: Vec::new() };
        index.check_structure()?;
        // `KeysByName` breaks ties, so that equally frequent keys come in alphabetical order.
        let mut keys: Vec<KeyId> = index.numbers(Section::KeysByName).iter().copied().map(KeyId).collect();
        keys.sort_by_key(|&key| std::cmp::Reverse(index.key_count(key)));
        index.keys_by_count = keys;
        Ok(index)
    }

    /// The checksum that the file states. Files with the same content have the same one.
    #[must_use]
    pub fn checksum(&self) -> u64 {
        self.map[16..CHECKED_FROM].try_into().map_or(0, u64::from_le_bytes)
    }

    /// Read the whole file and compare it with its checksum.
    pub fn verify(&self) -> Result<()> {
        let actual = u64::from(crc32fast::hash(&self.map[CHECKED_FROM..]));
        ensure!(self.checksum() == actual, "the checksum does not match, the file is damaged");
        Ok(())
    }

    fn check_structure(&self) -> Result<()> {
        use Section as S;
        let len = |section| self.sections[section as usize].len();
        let keys = len(S::KeyCounts);
        let values = len(S::ValueCounts);
        for (section, expected) in [
            (S::KeyNameOffsets, keys + 4),
            (S::KeysByName, keys),
            (S::KeyListOffsets, keys + 4),
            (S::KeyValues, keys + 4),
            (S::ValueNameOffsets, values + 4),
            (S::ValuesByName, values),
            (S::ValueListOffsets, values + 4),
        ] {
            ensure!(len(section) == expected && expected % 4 == 0, "{section:?} has the wrong length");
        }
        ensure!(
            self.numbers(S::KeysByName).iter().all(|&key| (key as usize) < keys / 4),
            "an entry points to a missing key"
        );
        ensure!(self.numbers(S::KeyValues).is_sorted(), "the values of the keys overlap");
        ensure!(
            self.numbers(S::KeyValues).last().map(|&n| n as usize * 4) == Some(values),
            "values do not add up"
        );
        Ok(())
    }

    fn bytes(&self, section: Section) -> &[u8] {
        &self.map[self.sections[section as usize].clone()]
    }

    fn numbers(&self, section: Section) -> &[u32] {
        bytemuck::cast_slice(self.bytes(section))
    }

    /// The part of `data` that belongs to entry `i`. Empty if the file is damaged.
    fn entry(&self, data: Section, offsets: Section, i: u32) -> &[u8] {
        let offsets = self.numbers(offsets);
        let i = i as usize;
        self.bytes(data).get(offsets[i] as usize..offsets[i + 1] as usize).unwrap_or_default()
    }

    /// What this dataset is.
    #[must_use]
    pub fn meta(&self) -> &Meta {
        &self.meta
    }

    /// Positions of all tagged objects of a type.
    #[must_use]
    pub fn type_run(&self, object_type: ObjectType) -> Run {
        let mut start = 0;
        for t in ObjectType::ALL {
            let end = start + self.meta.tagged.get(t) as u32;
            if t == object_type {
                return Run { start, end };
            }
            start = end;
        }
        unreachable!("ObjectType::ALL holds every type")
    }

    /// All keys, most frequent first.
    #[must_use]
    pub fn keys(&self) -> &[KeyId] {
        &self.keys_by_count
    }

    /// The values of a key, most frequent first.
    #[must_use]
    pub fn values(&self, key: KeyId) -> ValueIds {
        let starts = self.numbers(Section::KeyValues);
        ValueIds(starts[key.0 as usize]..starts[key.0 as usize + 1])
    }

    /// Look up a key by its exact name.
    #[must_use]
    pub fn find_key(&self, name: &str) -> Option<KeyId> {
        let by_name = self.numbers(Section::KeysByName);
        let at = by_name.binary_search_by(|&id| self.key_name(KeyId(id)).cmp(name)).ok()?;
        Some(KeyId(by_name[at]))
    }

    /// Look up a value of a key by its exact text.
    #[must_use]
    pub fn find_value(&self, key: KeyId, name: &str) -> Option<ValueId> {
        let ValueIds(range) = self.values(key);
        let by_name = &self.numbers(Section::ValuesByName)[range.start as usize..range.end as usize];
        let at = by_name.binary_search_by(|&id| self.value_name(ValueId(id)).cmp(name)).ok()?;
        Some(ValueId(by_name[at]))
    }

    /// Name of a key.
    #[must_use]
    pub fn key_name(&self, key: KeyId) -> &str {
        str::from_utf8(self.entry(Section::KeyNames, Section::KeyNameOffsets, key.0)).unwrap_or_default()
    }

    /// Text of a value.
    #[must_use]
    pub fn value_name(&self, value: ValueId) -> &str {
        str::from_utf8(self.entry(Section::ValueNames, Section::ValueNameOffsets, value.0))
            .unwrap_or_default()
    }

    /// The texts of all values of a key back to back, and where each of them starts in there. The
    /// last entry is the end of the last text. Empty if the file is damaged.
    pub(crate) fn value_texts(&self, key: KeyId) -> (&[u8], &[u32]) {
        let ValueIds(range) = self.values(key);
        let starts = &self.numbers(Section::ValueNameOffsets)[range.start as usize..=range.end as usize];
        let text = self.bytes(Section::ValueNames);
        let bounds = starts[0] as usize..starts[starts.len() - 1] as usize;
        text.get(bounds).map_or((&[], &[]), |text| (text, starts))
    }

    /// Number of objects with the key.
    #[must_use]
    pub fn key_count(&self, key: KeyId) -> u64 {
        self.numbers(Section::KeyCounts)[key.0 as usize].into()
    }

    /// Number of objects with the value.
    #[must_use]
    pub fn value_count(&self, value: ValueId) -> u64 {
        self.numbers(Section::ValueCounts)[value.0 as usize].into()
    }

    /// Positions of the objects with the key.
    #[must_use]
    pub fn key_runs(&self, key: KeyId) -> List<'_> {
        List::new(self.entry(Section::KeyLists, Section::KeyListOffsets, key.0))
    }

    /// Positions of the objects with the value.
    #[must_use]
    pub fn value_runs(&self, value: ValueId) -> List<'_> {
        List::new(self.entry(Section::ValueLists, Section::ValueListOffsets, value.0))
    }
}

/// The consecutive value ids of one key.
#[derive(Clone, Debug)]
pub struct ValueIds(Range<u32>);

impl ValueIds {
    /// Number of values.
    #[must_use]
    pub fn len(&self) -> usize {
        self.0.len()
    }

    /// Whether the key has no values.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }
}

impl IntoIterator for ValueIds {
    type Item = ValueId;
    type IntoIter = std::iter::Map<Range<u32>, fn(u32) -> ValueId>;

    fn into_iter(self) -> Self::IntoIter {
        self.0.map(ValueId)
    }
}
