//! Sorted, non-overlapping runs of positions, their compact encoding, and set operations.

use rayon::prelude::*;

/// Half-open range of positions `[start, end)`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Run {
    /// First position.
    pub start: u32,
    /// One past the last position.
    pub end: u32,
}

impl Run {
    /// Number of positions.
    #[must_use]
    pub fn len(self) -> u64 {
        u64::from(self.end - self.start)
    }

    /// Whether the run covers nothing.
    #[must_use]
    pub fn is_empty(self) -> bool {
        self.start == self.end
    }
}

/// Bytes [`write_varint`] needs for `value`.
#[must_use]
pub fn varint_len(value: u32) -> usize {
    ((38 - (value | 1).leading_zeros()) / 7) as usize
}

/// Write `value` as LEB128 at the start of `out`, returning the number of bytes used.
///
/// # Panics
/// If `out` is shorter than [`varint_len`].
pub fn write_varint(mut value: u32, out: &mut [u8]) -> usize {
    let mut i = 0;
    while value >= 0x80 {
        out[i] = (value as u8) | 0x80;
        value >>= 7;
        i += 1;
    }
    out[i] = value as u8;
    i + 1
}

/// Decoder for an encoded list: pairs of (gap since the previous run's end, length), as LEB128.
///
/// Damaged input can only end the iteration early or yield wrong runs that are still sorted and
/// non-overlapping. It never panics.
#[derive(Clone, Debug)]
pub struct Decoder<'a> {
    bytes: &'a [u8],
    end: u32,
}

impl<'a> Decoder<'a> {
    /// Decode `bytes` from the beginning.
    #[must_use]
    pub fn new(bytes: &'a [u8]) -> Self {
        Self { bytes, end: 0 }
    }

    #[inline]
    fn varint(&mut self) -> Option<u32> {
        let mut value = 0u32;
        let mut shift = 0;
        loop {
            let (&byte, rest) = self.bytes.split_first()?;
            self.bytes = rest;
            value |= u32::from(byte & 0x7f).checked_shl(shift)?;
            if byte < 0x80 {
                return Some(value);
            }
            shift += 7;
        }
    }
}

impl Iterator for Decoder<'_> {
    type Item = Run;

    #[inline]
    fn next(&mut self) -> Option<Run> {
        let start = self.end.checked_add(self.varint()?)?;
        self.end = start.checked_add(self.varint()?)?;
        Some(Run { start, end: self.end })
    }
}

/// Runs between two marks of a long list.
const RUNS_PER_BLOCK: usize = 64;
/// Lists of at most this many encoded bytes have no marks: reading them takes less than a jump.
const PLAIN_BYTES: usize = 256;
/// Bytes of one [`Mark`] in the file.
const MARK_BYTES: usize = 12;

/// Where a block of runs starts, so that a reader can jump into the middle of a long list.
#[derive(Clone, Copy, Debug, Default)]
struct Mark {
    /// End of the run before the block.
    end: u32,
    /// Positions covered by all runs before the block.
    rank: u32,
    /// Where the block starts in the encoded runs.
    offset: u32,
}

/// Sizes of one encoded list, collected before anything is written.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct ListSize {
    /// Number of runs.
    pub runs: u32,
    /// Bytes of the encoded runs.
    pub bytes: u32,
}

impl ListSize {
    fn marks(self) -> usize {
        if self.bytes as usize <= PLAIN_BYTES { 0 } else { (self.runs as usize).div_ceil(RUNS_PER_BLOCK) }
    }

    /// Bytes the list takes in the file.
    pub fn stored(self) -> usize {
        let marks = self.marks();
        self.bytes as usize + if marks == 0 { 0 } else { 4 + marks * MARK_BYTES }
    }
}

/// Writes one list into its place in the file, run by run.
#[derive(Debug)]
pub(crate) struct ListWriter {
    /// Start of the encoded runs, relative to the list.
    base: u32,
    offset: u32,
    runs: u32,
    end: u32,
    rank: u32,
}

impl ListWriter {
    /// Start a list. `out` is its place in the file, [`ListSize::stored`] bytes long.
    pub fn new(size: ListSize, out: &mut [u8]) -> Self {
        let marks = size.marks();
        let base = size.stored() as u32 - size.bytes;
        if marks > 0 {
            out[..4].copy_from_slice(&(marks as u32).to_le_bytes());
        }
        Self { base, offset: 0, runs: 0, end: 0, rank: 0 }
    }

    /// Append a run that starts `gap` after the previous one and covers `len` positions.
    pub fn push(&mut self, gap: u32, len: u32, out: &mut [u8]) {
        if self.base > 0 && (self.runs as usize).is_multiple_of(RUNS_PER_BLOCK) {
            let at = 4 + self.runs as usize / RUNS_PER_BLOCK * MARK_BYTES;
            for (i, number) in [self.end, self.rank, self.offset].into_iter().enumerate() {
                out[at + i * 4..][..4].copy_from_slice(&number.to_le_bytes());
            }
        }
        for number in [gap, len] {
            self.offset += write_varint(number, &mut out[(self.base + self.offset) as usize..]) as u32;
        }
        self.runs += 1;
        self.end += gap + len;
        self.rank += len;
    }
}

/// An encoded list of runs. Long lists start with marks: their number, then for every
/// [`RUNS_PER_BLOCK`] runs a [`Mark`]. Short lists are only runs. The length in bytes tells which.
#[derive(Clone, Copy, Debug)]
pub struct List<'a> {
    marks: &'a [[u8; MARK_BYTES]],
    runs: &'a [u8],
}

impl<'a> List<'a> {
    /// Read a list as the index file stores it. Damaged marks give an empty list.
    #[must_use]
    pub fn new(bytes: &'a [u8]) -> Self {
        if bytes.len() <= PLAIN_BYTES {
            return Self { marks: &[], runs: bytes };
        }
        let empty = Self { marks: &[], runs: &[] };
        let Some((count, rest)) = bytes.split_first_chunk::<4>() else { return empty };
        let marks = (u32::from_le_bytes(*count) as usize).checked_mul(MARK_BYTES);
        let Some((marks, runs)) = marks.and_then(|marks| rest.split_at_checked(marks)) else { return empty };
        Self { marks: marks.as_chunks().0, runs }
    }

    /// All runs in order.
    #[must_use]
    pub fn iter(self) -> Decoder<'a> {
        Decoder::new(self.runs)
    }

    fn mark(self, block: usize) -> Mark {
        let number = |at: usize| {
            let bytes = &self.marks[block][at..at + 4];
            u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]])
        };
        Mark { end: number(0), rank: number(4), offset: number(8) }
    }

    /// The last block at or after `from` that starts at or before `position`. Gallops.
    fn block_at(self, from: usize, position: u32) -> usize {
        let mut step = 1;
        let mut low = from;
        while low + step < self.marks.len() && self.mark(low + step).end <= position {
            low += step;
            step *= 2;
        }
        let mut high = (low + step).min(self.marks.len());
        while low + 1 < high {
            let middle = low.midpoint(high);
            if self.mark(middle).end <= position { low = middle } else { high = middle }
        }
        low
    }

    /// Whether jumping to each run of `selection` beats reading the whole list.
    fn worth_jumping(self, selection: &[Run]) -> bool {
        self.marks.len() > selection.len()
    }
}

/// Walks through a list towards ever higher positions, jumping over blocks in between.
struct Cursor<'a> {
    list: List<'a>,
    block: usize,
    decoder: Decoder<'a>,
    /// The first run that ends behind the last position asked for. `None` at the end of the list.
    run: Option<Run>,
    /// Positions covered by all runs before `run`.
    rank: u32,
}

impl<'a> Cursor<'a> {
    fn new(list: List<'a>) -> Self {
        let mut decoder = list.iter();
        let run = decoder.next();
        Self { list, block: 0, decoder, run, rank: 0 }
    }

    #[inline]
    fn step(&mut self, run: Run) {
        // Wraps only for damaged files, where any number is as wrong as another.
        self.rank = self.rank.wrapping_add(run.end - run.start);
        self.run = self.decoder.next();
    }

    /// Move to the first run that ends behind `position`.
    fn seek(&mut self, position: u32) {
        if self.run.is_none_or(|run| run.end > position) {
            return;
        }
        let block = self.list.block_at(self.block, position);
        if block > self.block {
            let mark = self.list.mark(block);
            self.block = block;
            self.rank = mark.rank;
            let bytes = self.list.runs.get(mark.offset as usize..).unwrap_or_default();
            self.decoder = Decoder { bytes, end: mark.end };
            self.run = self.decoder.next();
        }
        while let Some(run) = self.run.filter(|run| run.end <= position) {
            self.step(run);
        }
    }

    /// Number of positions in the list before `position`.
    fn rank(&mut self, position: u32) -> u32 {
        self.seek(position);
        self.rank.wrapping_add(self.run.map_or(0, |run| position.saturating_sub(run.start)))
    }
}

/// Total number of positions in `runs`.
#[must_use]
pub fn total(runs: &[Run]) -> u64 {
    runs.iter().map(|r| r.len()).sum()
}

/// Index of the first run at or after `from` that ends behind `position`. Gallops, so skipping far
/// ahead in a long selection stays cheap.
#[inline]
fn seek(runs: &[Run], from: usize, position: u32) -> usize {
    let mut step = 1;
    let mut low = from;
    while low + step < runs.len() && runs[low + step].end <= position {
        low += step;
        step *= 2;
    }
    let high = (low + step + 1).min(runs.len());
    low + runs[low..high].partition_point(|r| r.end <= position)
}

/// Call `emit` for every overlap between `selection` and `list`, in order.
#[inline]
fn for_each_overlap(selection: &[Run], list: impl Iterator<Item = Run>, mut emit: impl FnMut(Run)) {
    let mut i = 0;
    for run in list {
        i = seek(selection, i, run.start);
        if i == selection.len() {
            return;
        }
        while let Some(s) = selection.get(i).filter(|s| s.start < run.end) {
            emit(Run { start: s.start.max(run.start), end: s.end.min(run.end) });
            if s.end > run.end {
                break;
            }
            i += 1;
        }
    }
}

/// Number of positions in both `selection` and `list`.
#[must_use]
pub fn count_overlap(selection: &[Run], list: List) -> u64 {
    if list.worth_jumping(selection) {
        let mut cursor = Cursor::new(list);
        let mut n = 0;
        for run in selection {
            let before = cursor.rank(run.start);
            n += u64::from(cursor.rank(run.end).wrapping_sub(before));
        }
        return n;
    }
    let mut n = 0;
    for_each_overlap(selection, list.iter(), |r| n += r.len());
    n
}

/// Positions in both `selection` and `list`.
#[must_use]
pub fn intersect(selection: &[Run], list: List) -> Vec<Run> {
    let mut out = Vec::new();
    if list.worth_jumping(selection) {
        let mut cursor = Cursor::new(list);
        for s in selection {
            cursor.seek(s.start);
            while let Some(run) = cursor.run.filter(|run| run.start < s.end) {
                push(&mut out, Run { start: s.start.max(run.start), end: s.end.min(run.end) });
                if run.end > s.end {
                    break;
                }
                cursor.step(run);
            }
        }
    } else {
        for_each_overlap(selection, list.iter(), |r| push(&mut out, r));
    }
    out
}

/// Positions in both of two decoded lists.
#[must_use]
pub fn overlap(a: &[Run], b: &[Run]) -> Vec<Run> {
    let mut out = Vec::new();
    for_each_overlap(a, b.iter().copied(), |r| push(&mut out, r));
    out
}

/// Positions in `selection` that are not in `list`.
#[must_use]
pub fn subtract(selection: &[Run], list: impl Iterator<Item = Run>) -> Vec<Run> {
    let mut out = Vec::new();
    let mut list = list.peekable();
    for s in selection {
        let mut start = s.start;
        while let Some(&run) = list.peek() {
            if run.start >= s.end {
                break;
            }
            if run.start > start {
                push(&mut out, Run { start, end: run.start });
            }
            start = start.max(run.end);
            if run.end > s.end {
                break;
            }
            list.next();
        }
        if start < s.end {
            push(&mut out, Run { start, end: s.end });
        }
    }
    out
}

/// Union of runs given in any order.
#[must_use]
pub fn union(mut runs: Vec<Run>) -> Vec<Run> {
    runs.par_sort_unstable_by_key(|r| r.start);
    let mut out: Vec<Run> = Vec::with_capacity(runs.len());
    for run in runs {
        push(&mut out, run);
    }
    out
}

/// Append `run`, merging it into the last run when they touch or overlap.
#[inline]
fn push(out: &mut Vec<Run>, run: Run) {
    if run.is_empty() {
        return;
    }
    match out.last_mut() {
        Some(last) if last.end >= run.start => last.end = last.end.max(run.end),
        _ => out.push(run),
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use super::*;

    /// Small deterministic generator, so that a failing case can be repeated.
    struct Rng(u64);
    impl Rng {
        fn below(&mut self, n: u32) -> u32 {
            self.0 = self.0.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
            ((self.0 >> 33) as u32) % n
        }
        fn set(&mut self) -> BTreeSet<u32> {
            let size = self.below(60);
            let mut set = BTreeSet::new();
            for _ in 0..size {
                let start = self.below(200);
                set.extend(start..start + self.below(9));
            }
            set
        }
    }

    fn runs(set: &BTreeSet<u32>) -> Vec<Run> {
        union(set.iter().map(|&p| Run { start: p, end: p + 1 }).collect())
    }

    fn positions(runs: &[Run]) -> BTreeSet<u32> {
        assert!(runs.windows(2).all(|w| w[0].end < w[1].start), "sorted and merged: {runs:?}");
        runs.iter().flat_map(|r| r.start..r.end).collect()
    }

    fn encode(runs: &[Run]) -> Vec<u8> {
        let gaps = || {
            let ends = std::iter::once(0).chain(runs.iter().map(|r| r.end));
            ends.zip(runs).map(|(end, r)| (r.start - end, r.end - r.start))
        };
        let bytes = gaps().map(|(gap, len)| varint_len(gap) + varint_len(len)).sum::<usize>();
        let size = ListSize { runs: runs.len() as u32, bytes: bytes as u32 };
        let mut out = vec![0; size.stored()];
        let mut writer = ListWriter::new(size, &mut out);
        gaps().for_each(|(gap, len)| writer.push(gap, len, &mut out));
        assert_eq!((writer.base + writer.offset) as usize, out.len());
        out
    }

    #[test]
    fn set_operations_match_plain_sets() {
        let mut rng = Rng(7);
        for _ in 0..3000 {
            let (a, b) = (rng.set(), rng.set());
            let (ra, eb) = (runs(&a), encode(&runs(&b)));
            let both: BTreeSet<u32> = a.intersection(&b).copied().collect();
            assert_eq!(positions(&intersect(&ra, List::new(&eb))), both);
            assert_eq!(count_overlap(&ra, List::new(&eb)), both.len() as u64);
            assert_eq!(positions(&subtract(&ra, List::new(&eb).iter())), a.difference(&b).copied().collect());
        }
    }

    #[test]
    fn long_lists_match_plain_sets() {
        let mut rng = Rng(11);
        for round in 0..200 {
            // Thousands of runs with gaps of very different size, so that jumps cross many blocks.
            let mut long = BTreeSet::new();
            let mut at = 0;
            for _ in 0..300 + rng.below(3000) {
                at += 1 + if rng.below(50) == 0 { rng.below(900) } else { rng.below(6) };
                let len = 1 + rng.below(4);
                long.extend(at..at + len);
                at += len;
            }
            let mut few = BTreeSet::new();
            for _ in 0..=rng.below(if round % 2 == 0 { 6 } else { 400 }) {
                let start = rng.below(at + 50);
                few.extend(start..start + rng.below(700));
            }
            let (list, selection) = (encode(&runs(&long)), runs(&few));
            assert!(!List::new(&list).marks.is_empty());
            assert_eq!(positions(&List::new(&list).iter().collect::<Vec<_>>()), long);
            let both: BTreeSet<u32> = long.intersection(&few).copied().collect();
            assert_eq!(count_overlap(&selection, List::new(&list)), both.len() as u64);
            assert_eq!(positions(&intersect(&selection, List::new(&list))), both);
        }
    }

    #[test]
    fn damaged_marks_do_not_panic() {
        let mut rng = Rng(5);
        let every_third: Vec<Run> = (0..2000).map(|i| Run { start: i * 3, end: i * 3 + 1 }).collect();
        let good = encode(&every_third);
        let selection = [Run { start: 100, end: 900 }, Run { start: 4000, end: u32::MAX }];
        for _ in 0..2000 {
            let mut bad = good.clone();
            for _ in 0..4 {
                let at = rng.below(500) as usize;
                bad[at] = rng.below(256) as u8;
            }
            let _ = (count_overlap(&selection, List::new(&bad)), intersect(&selection, List::new(&bad)));
        }
    }

    #[test]
    fn varint_round_trips_at_the_size_borders() {
        for value in
            [0, 1, 127, 128, 16_383, 16_384, 2_097_151, 2_097_152, 268_435_455, 268_435_456, u32::MAX]
        {
            let mut buf = [0; 5];
            let n = write_varint(value, &mut buf);
            assert_eq!(n, varint_len(value), "{value}");
            assert_eq!(Decoder::new(&buf[..n]).varint(), Some(value));
        }
    }

    #[test]
    fn damaged_lists_end_instead_of_panicking() {
        for bytes in [&[0xff][..], &[0xff; 9][..], &[1][..], &[0xff, 0xff, 0xff, 0xff, 0x0f, 1][..]] {
            assert_eq!(Decoder::new(bytes).count(), 0, "{bytes:?}");
        }
    }
}
