//! Sorted, non-overlapping runs of positions, their compact encoding, and set operations.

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
        Some(Run {
            start,
            end: self.end,
        })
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
            emit(Run {
                start: s.start.max(run.start),
                end: s.end.min(run.end),
            });
            if s.end > run.end {
                break;
            }
            i += 1;
        }
    }
}

/// Number of positions in both `selection` and `list`.
#[must_use]
pub fn count_overlap(selection: &[Run], list: impl Iterator<Item = Run>) -> u64 {
    let mut n = 0;
    for_each_overlap(selection, list, |r| n += r.len());
    n
}

/// Positions in both `selection` and `list`.
#[must_use]
pub fn intersect(selection: &[Run], list: impl Iterator<Item = Run>) -> Vec<Run> {
    let mut out = Vec::new();
    for_each_overlap(selection, list, |r| push(&mut out, r));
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
                push(
                    &mut out,
                    Run {
                        start,
                        end: run.start,
                    },
                );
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
    runs.sort_unstable_by_key(|r| r.start);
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
            self.0 = self
                .0
                .wrapping_mul(6_364_136_223_846_793_005)
                .wrapping_add(1_442_695_040_888_963_407);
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
        union(
            set.iter()
                .map(|&p| Run {
                    start: p,
                    end: p + 1,
                })
                .collect(),
        )
    }

    fn positions(runs: &[Run]) -> BTreeSet<u32> {
        assert!(
            runs.windows(2).all(|w| w[0].end < w[1].start),
            "sorted and merged: {runs:?}"
        );
        runs.iter().flat_map(|r| r.start..r.end).collect()
    }

    fn encode(runs: &[Run]) -> Vec<u8> {
        let mut out = Vec::new();
        let mut end = 0;
        for r in runs {
            for value in [r.start - end, r.end - r.start] {
                let mut buf = [0; 5];
                let n = write_varint(value, &mut buf);
                assert_eq!(n, varint_len(value));
                out.extend_from_slice(&buf[..n]);
            }
            end = r.end;
        }
        out
    }

    #[test]
    fn set_operations_match_plain_sets() {
        let mut rng = Rng(7);
        for _ in 0..3000 {
            let (a, b) = (rng.set(), rng.set());
            let (ra, eb) = (runs(&a), encode(&runs(&b)));
            let both: BTreeSet<u32> = a.intersection(&b).copied().collect();
            assert_eq!(positions(&intersect(&ra, Decoder::new(&eb))), both);
            assert_eq!(count_overlap(&ra, Decoder::new(&eb)), both.len() as u64);
            assert_eq!(
                positions(&subtract(&ra, Decoder::new(&eb))),
                a.difference(&b).copied().collect()
            );
        }
    }

    #[test]
    fn varint_round_trips_at_the_size_borders() {
        for value in [
            0,
            1,
            127,
            128,
            16_383,
            16_384,
            2_097_151,
            2_097_152,
            268_435_455,
            268_435_456,
            u32::MAX,
        ] {
            let mut buf = [0; 5];
            let n = write_varint(value, &mut buf);
            assert_eq!(n, varint_len(value), "{value}");
            assert_eq!(Decoder::new(&buf[..n]).varint(), Some(value));
        }
    }

    #[test]
    fn damaged_lists_end_instead_of_panicking() {
        for bytes in [
            &[0xff][..],
            &[0xff; 9][..],
            &[1][..],
            &[0xff, 0xff, 0xff, 0xff, 0x0f, 1][..],
        ] {
            assert_eq!(Decoder::new(bytes).count(), 0, "{bytes:?}");
        }
    }
}
