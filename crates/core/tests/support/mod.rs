//! Test data: random tagged objects and a minimal PBF writer for them.

use std::collections::BTreeMap;
use std::io::Write;
use std::path::Path;

use tagfacets_core::ObjectType;

/// An OSM object as far as the index cares.
#[derive(Clone, Debug)]
pub struct Object {
    pub kind: ObjectType,
    pub tags: BTreeMap<String, String>,
}

impl Object {
    pub fn new(kind: ObjectType, tags: &[(&str, &str)]) -> Self {
        Self { kind, tags: tags.iter().map(|&(k, v)| (k.to_owned(), v.to_owned())).collect() }
    }
}

/// Small deterministic generator, so that a failing case can be repeated.
pub struct Rng(pub u64);

impl Rng {
    pub fn below(&mut self, n: usize) -> usize {
        self.0 = self.0.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
        ((self.0 >> 33) as usize) % n
    }

    /// Prefers low numbers, like real tag frequencies do.
    pub fn skewed(&mut self, n: usize) -> usize {
        let bound = self.below(n) + 1;
        self.below(bound)
    }

    pub fn pick<'a, T>(&mut self, from: &'a [T]) -> &'a T {
        &from[self.below(from.len())]
    }
}

const SIGNS: [&str; 6] =
    ["DE:240", "DE:240,1022-10", "DE:1022-10", "DE:1022-101", "DE:239;DE:1022-10", "none"];

pub fn random_objects(rng: &mut Rng, n: usize) -> Vec<Object> {
    let object = |_| {
        let mut tags = BTreeMap::new();
        for _ in 0..rng.below(5) {
            let key = rng.skewed(8);
            let value = match key {
                0 => format!("v{}", rng.skewed(4)),
                1 => (*rng.pick(&SIGNS)).to_owned(),
                2 => format!("Straße {}", rng.below(500)),
                _ => format!("V{}", rng.skewed(30)),
            };
            tags.insert(format!("key{key}"), value);
        }
        Object { kind: *rng.pick(&ObjectType::ALL), tags }
    };
    (0..n).map(object).collect()
}

fn varint(mut value: u64, out: &mut Vec<u8>) {
    while value >= 0x80 {
        out.push(value as u8 | 0x80);
        value >>= 7;
    }
    out.push(value as u8);
}

fn field(number: u64, bytes: &[u8], out: &mut Vec<u8>) {
    varint(number << 3 | 2, out);
    varint(bytes.len() as u64, out);
    out.extend_from_slice(bytes);
}

fn packed(numbers: impl IntoIterator<Item = u64>) -> Vec<u8> {
    let mut out = Vec::new();
    numbers.into_iter().for_each(|n| varint(n, &mut out));
    out
}

fn blob(kind: &str, data: &[u8], out: &mut impl Write) {
    // The three ways to store a block: as it is, compressed with its size, compressed without it.
    let mut blob = Vec::new();
    let way = data.len() % 3;
    if way == 0 {
        field(1, data, &mut blob);
    } else {
        if way == 1 {
            varint(2 << 3, &mut blob);
            varint(data.len() as u64, &mut blob);
        }
        let mut compressor = libdeflater::Compressor::new(libdeflater::CompressionLvl::fastest());
        let mut zlib = vec![0; compressor.zlib_compress_bound(data.len())];
        let len = compressor.zlib_compress(data, &mut zlib).unwrap();
        field(3, &zlib[..len], &mut blob);
    }
    let mut header = Vec::new();
    field(1, kind.as_bytes(), &mut header);
    varint(3 << 3, &mut header);
    varint(blob.len() as u64, &mut header);
    out.write_all(&(header.len() as u32).to_be_bytes()).unwrap();
    out.write_all(&header).unwrap();
    out.write_all(&blob).unwrap();
}

fn header(timestamp: u64, out: &mut impl Write) {
    let mut header = Vec::new();
    field(4, b"OsmSchema-V0.6", &mut header);
    varint(32 << 3, &mut header);
    varint(timestamp, &mut header);
    blob("OSMHeader", &header, out);
}

fn way_or_relation(kind: ObjectType, tags: &[(u64, u64)]) -> Vec<u8> {
    let mut element = Vec::new();
    varint(1 << 3, &mut element);
    varint(1, &mut element);
    field(2, &packed(tags.iter().map(|t| t.0)), &mut element);
    field(3, &packed(tags.iter().map(|t| t.1)), &mut element);
    let mut group = Vec::new();
    field(if kind == ObjectType::Way { 3 } else { 4 }, &element, &mut group);
    group
}

fn block<'a>(strings: impl Iterator<Item = &'a [u8]>, groups: &[Vec<u8>], out: &mut impl Write) {
    let mut table = Vec::new();
    strings.for_each(|s| field(1, s, &mut table));
    let mut block = Vec::new();
    field(1, &table, &mut block);
    for group in groups {
        field(2, group, &mut block);
    }
    blob("OSMData", &block, out);
}

/// Write ways whose tags are given as numbers in `strings`, however odd the strings are.
pub fn write_raw_ways(path: &Path, strings: &[&[u8]], ways: &[&[(u64, u64)]]) {
    let mut out = std::fs::File::create(path).unwrap();
    header(1, &mut out);
    let groups: Vec<_> = ways.iter().map(|tags| way_or_relation(ObjectType::Way, tags)).collect();
    block(strings.iter().copied(), &groups, &mut out);
}

/// Write a PBF file whose blocks hold the given objects. Coordinates and ids are all dummies.
pub fn write_pbf<'a>(path: &Path, timestamp: u64, blocks: impl Iterator<Item = &'a [Object]>) {
    let mut out = std::io::BufWriter::new(std::fs::File::create(path).unwrap());
    header(timestamp, &mut out);

    for objects in blocks {
        let mut strings: Vec<&str> = vec![""];
        let mut number = |s: &'a str| {
            let at = strings.iter().position(|&x| x == s).unwrap_or_else(|| {
                strings.push(s);
                strings.len() - 1
            });
            at as u64
        };
        let mut groups = Vec::new();
        let mut dense = Vec::new();
        let mut nodes = 0;
        for object in objects {
            let tags: Vec<(u64, u64)> = object.tags.iter().map(|(k, v)| (number(k), number(v))).collect();
            if object.kind == ObjectType::Node {
                nodes += 1;
                dense.extend(tags.iter().flat_map(|&(k, v)| [k, v]).chain([0]));
                continue;
            }
            groups.push(way_or_relation(object.kind, &tags));
        }
        let mut dense_nodes = Vec::new();
        for coordinate in [1, 8, 9] {
            field(coordinate, &packed(vec![2; nodes]), &mut dense_nodes);
        }
        field(10, &packed(dense), &mut dense_nodes);
        let mut group = Vec::new();
        field(2, &dense_nodes, &mut group);
        groups.push(group);

        block(strings.iter().map(|s| s.as_bytes()), &groups, &mut out);
    }
}
