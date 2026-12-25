//! Reads the tags out of an OSM PBF file and skips everything else.
//!
//! Most of a PBF file is coordinates, ids and node lists. A general reader decodes them all, which
//! takes longer than everything the index needs. Format: <https://wiki.openstreetmap.org/wiki/PBF_Format>.

use std::fs::File;
use std::ops::Range;
use std::path::Path;

use anyhow::{Context, Result, anyhow, bail, ensure};
use memmap2::Mmap;

use crate::object::ObjectType;

/// Limits from the format description. A file that exceeds them is damaged.
const MAX_BLOB_HEADER: usize = 64 * 1024;
const MAX_BLOCK: usize = 32 * 1024 * 1024;

/// An open PBF file.
pub(super) struct Pbf {
    map: Mmap,
    /// Where the blocks with OSM data are.
    pub blocks: Vec<Range<usize>>,
    /// Time of the data in seconds since 1970, if the file says so.
    pub timestamp: Option<i64>,
}

impl Pbf {
    pub fn open(path: &Path) -> Result<Self> {
        let file = File::open(path).with_context(|| format!("opening {}", path.display()))?;
        // SAFETY: The PBF is only read. Changing it during the build would at worst give decode errors.
        let map = unsafe { Mmap::map(&file) }.with_context(|| format!("mapping {}", path.display()))?;
        let mut pbf = Self { map, blocks: Vec::new(), timestamp: None };
        pbf.find_blocks().with_context(|| format!("reading {}", path.display()))?;
        Ok(pbf)
    }

    fn find_blocks(&mut self) -> Result<()> {
        let mut at = 0;
        while at < self.map.len() {
            let cut_off = || anyhow!("the file is cut off or is no PBF file");
            let len = self.map[at..].first_chunk().ok_or_else(cut_off)?;
            let len = u32::from_be_bytes(*len) as usize;
            ensure!(len <= MAX_BLOB_HEADER, "this is not a PBF file: a blob header has {len} bytes");
            let header = self.map.get(at + 4..at + 4 + len).ok_or_else(cut_off)?;
            let (mut kind, mut size) = (&[][..], 0);
            for field in Fields(header) {
                match field? {
                    (1, Value::Bytes(name)) => kind = name,
                    (3, Value::Number(n)) => size = usize::try_from(n)?,
                    _ => {}
                }
            }
            let start = at + 4 + len;
            let blob =
                start..start.checked_add(size).filter(|&end| end <= self.map.len()).ok_or_else(cut_off)?;
            at = blob.end;
            match kind {
                b"OSMHeader" => self.read_header(blob)?,
                b"OSMData" => self.blocks.push(blob),
                _ => {}
            }
        }
        ensure!(!self.blocks.is_empty(), "the file holds no OSM data");
        Ok(())
    }

    fn read_header(&mut self, blob: Range<usize>) -> Result<()> {
        let mut buffer = Vec::new();
        let mut timestamp = None;
        for field in Fields(self.unpack(blob, &mut Unpacker::default(), &mut buffer)?) {
            match field? {
                (4, Value::Bytes(b"HistoricalInformation")) => bail!(
                    "it holds the history of objects. Extract one point in time first, for example with \
                     `osmium time-filter`"
                ),
                (32, Value::Number(seconds)) => timestamp = Some(seconds.cast_signed()),
                _ => {}
            }
        }
        self.timestamp = timestamp;
        Ok(())
    }

    /// The content of a block. `buffer` is where it goes if it is compressed.
    pub fn unpack<'a>(
        &'a self,
        blob: Range<usize>,
        unpacker: &mut Unpacker,
        buffer: &'a mut Vec<u8>,
    ) -> Result<&'a [u8]> {
        let at = blob.start;
        let mut size = None;
        let mut packed = None;
        for field in Fields(&self.map[blob]) {
            match field? {
                (1, Value::Bytes(raw)) => return Ok(raw),
                (2, Value::Number(n)) => size = Some(usize::try_from(n)?),
                (3, Value::Bytes(zlib)) => packed = Some(zlib),
                (4..=7, _) => bail!(
                    "the block at byte {at} is not packed with zlib. Convert the file first: \
                     `osmium cat in.osm.pbf -o out.osm.pbf`"
                ),
                _ => {}
            }
        }
        let packed = packed.with_context(|| format!("the block at byte {at} is empty"))?;
        // Writers may leave out the size.
        let room = size.unwrap_or(MAX_BLOCK);
        ensure!(room <= MAX_BLOCK, "the block at byte {at} is too large");
        buffer.clear();
        buffer.resize(room, 0);
        let written = unpacker.0.zlib_decompress(packed, buffer).ok();
        let written = written.filter(|&n| size.is_none_or(|size| n == size));
        buffer.truncate(written.with_context(|| format!("the block at byte {at} is damaged"))?);
        Ok(buffer)
    }
}

/// Decompresses blocks. Creating one costs more than using it, so keep it.
pub(super) struct Unpacker(libdeflater::Decompressor);

impl Default for Unpacker {
    fn default() -> Self {
        Self(libdeflater::Decompressor::new())
    }
}

/// Content of a field. Numbers of fixed size are left out: nothing here needs them.
enum Value<'a> {
    Number(u64),
    Bytes(&'a [u8]),
    Skipped,
}

/// The fields of a Protocol Buffers message with their numbers.
struct Fields<'a>(&'a [u8]);

impl<'a> Fields<'a> {
    fn field(&mut self) -> Option<(u64, Value<'a>)> {
        let tag = varint(&mut self.0)?;
        let mut take = |len: usize| {
            let (bytes, rest) = self.0.split_at_checked(len)?;
            self.0 = rest;
            Some(bytes)
        };
        let value = match tag & 7 {
            0 => Value::Number(varint(&mut self.0)?),
            1 => take(8).map(|_| Value::Skipped)?,
            2 => {
                let len = usize::try_from(varint(&mut self.0)?).ok()?;
                let (bytes, rest) = self.0.split_at_checked(len)?;
                self.0 = rest;
                Value::Bytes(bytes)
            }
            5 => take(4).map(|_| Value::Skipped)?,
            _ => return None,
        };
        Some((tag >> 3, value))
    }
}

impl<'a> Iterator for Fields<'a> {
    type Item = Result<(u64, Value<'a>)>;

    fn next(&mut self) -> Option<Self::Item> {
        if self.0.is_empty() {
            return None;
        }
        let field = self.field();
        if field.is_none() {
            self.0 = &[];
        }
        Some(field.context("damaged Protocol Buffers message"))
    }
}

#[inline]
fn varint(bytes: &mut &[u8]) -> Option<u64> {
    let mut value = 0;
    for shift in (0..64).step_by(7) {
        let (&byte, rest) = bytes.split_first()?;
        *bytes = rest;
        value |= u64::from(byte & 0x7f) << shift;
        if byte < 0x80 {
            return Some(value);
        }
    }
    None
}

/// Append a list of numbers. Writers may pack them into one field or repeat the field.
fn numbers(value: &Value, out: &mut Vec<u32>) -> Result<()> {
    match value {
        Value::Number(n) => out.push(u32::try_from(*n)?),
        &Value::Bytes(mut packed) => {
            while !packed.is_empty() {
                out.push(u32::try_from(varint(&mut packed).context("a list of numbers is cut off")?)?);
            }
        }
        Value::Skipped => bail!("a list of numbers has the wrong type"),
    }
    Ok(())
}

/// Read a block. Returns its texts and calls `object(type, keys, values)` for every object, with
/// keys and values as numbers of texts. An object without tags has empty lists.
pub(super) fn read_block(
    block: &[u8],
    mut object: impl FnMut(ObjectType, &[u32], &[u32]),
) -> Result<Vec<&[u8]>> {
    let mut texts = Vec::new();
    let (mut keys, mut values, mut dense) = (Vec::new(), Vec::new(), Vec::new());
    for field in Fields(block) {
        match field? {
            (1, Value::Bytes(table)) => {
                for text in Fields(table) {
                    if let (1, Value::Bytes(text)) = text? {
                        texts.push(text);
                    }
                }
            }
            (2, Value::Bytes(group)) => {
                for member in Fields(group) {
                    let (kind, message) = match member? {
                        (1, Value::Bytes(node)) => (ObjectType::Node, node),
                        (2, Value::Bytes(nodes)) => {
                            dense_nodes(nodes, &mut dense, &mut keys, &mut values, &mut object)?;
                            continue;
                        }
                        (3, Value::Bytes(way)) => (ObjectType::Way, way),
                        (4, Value::Bytes(relation)) => (ObjectType::Relation, relation),
                        _ => continue,
                    };
                    keys.clear();
                    values.clear();
                    for field in Fields(message) {
                        match field? {
                            (2, value) => numbers(&value, &mut keys)?,
                            (3, value) => numbers(&value, &mut values)?,
                            _ => {}
                        }
                    }
                    ensure!(
                        keys.len() == values.len(),
                        "an object has a different number of keys and values"
                    );
                    object(kind, &keys, &values);
                }
            }
            _ => {}
        }
    }
    Ok(texts)
}

/// Nodes in columns: all ids, then for each node `key value key value … 0`.
fn dense_nodes(
    nodes: &[u8],
    tags: &mut Vec<u32>,
    keys: &mut Vec<u32>,
    values: &mut Vec<u32>,
    object: &mut impl FnMut(ObjectType, &[u32], &[u32]),
) -> Result<()> {
    tags.clear();
    let mut count = 0;
    for field in Fields(nodes) {
        match field? {
            // Every number ends with its only byte below 128.
            (1, Value::Bytes(ids)) => count += ids.iter().filter(|&&byte| byte < 0x80).count(),
            (1, Value::Number(_)) => count += 1,
            (10, value) => numbers(&value, tags)?,
            _ => {}
        }
    }
    let mut tags = tags.iter().copied();
    for _ in 0..count {
        keys.clear();
        values.clear();
        while let Some(key) = tags.next().filter(|&key| key != 0) {
            keys.push(key);
            values.push(tags.next().context("a node has a key without a value")?);
        }
        object(ObjectType::Node, keys, values);
    }
    ensure!(tags.next().is_none(), "there are more tags than nodes");
    Ok(())
}
