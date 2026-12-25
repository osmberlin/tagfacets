//! Fast search for values that contain a text.
//!
//! The texts of all values of a key lie back to back in the index. Scanning them as one long text is
//! much faster than looking at each value, because the search can skip ahead without knowing where a
//! value ends.

use std::sync::LazyLock;

use rayon::prelude::*;
use regex::bytes::Regex;
use rustc_hash::FxHashMap;

use crate::index::{Index, KeyId, ValueId};
use crate::items;

/// Values scanned by one thread at a time.
const VALUES_PER_PIECE: usize = 4096;
/// Letters of the search text that the scan looks for. Hits are then compared in full.
const SCANNED_LETTERS: usize = 24;

/// Finds values that contain a text, ignoring case.
#[derive(Debug)]
pub(crate) struct TextFinder {
    /// Lowercase.
    needle: String,
    /// Matches in every text that contains `needle`, and maybe in some more. `None` looks at all.
    scan: Option<Regex>,
}

impl TextFinder {
    pub fn new(text: &str) -> Self {
        let needle = items::lower(text).into_owned();
        Self { scan: scan_pattern(&needle), needle }
    }

    /// Whether `text` contains what this looks for.
    pub fn is_in(&self, text: &str) -> bool {
        self.needle.is_empty() || items::lower(text).contains(&self.needle)
    }

    /// Up to `limit` values of `key`, most frequent first, that contain the text and pass `test`.
    pub fn values(
        &self,
        index: &Index,
        key: KeyId,
        limit: usize,
        test: impl Fn(&str) -> bool + Sync,
    ) -> Vec<ValueId> {
        let ids: Vec<ValueId> = index.values(key).into_iter().collect();
        let pieces = ids.len().div_ceil(VALUES_PER_PIECE);
        let mut found = Vec::new();
        // Frequent texts fill the limit early, so start small.
        let mut step = if limit == usize::MAX { pieces.max(1) } else { 1 };
        let mut next = 0;
        while next < pieces && found.len() < limit {
            let end = (next + step).min(pieces);
            found.par_extend((next..end).into_par_iter().flat_map_iter(|piece| {
                let from = piece * VALUES_PER_PIECE;
                let to = (from + VALUES_PER_PIECE).min(ids.len());
                let hits = self.hits(index, key, from, to).map(|at| ids[at]);
                hits.filter(|&value| test(index.value_name(value))).take(limit)
            }));
            next = end;
            step *= 2;
        }
        found.truncate(limit);
        found
    }

    /// Which of the values `from..to` of `key` contain the text.
    fn hits<'a>(
        &'a self,
        index: &'a Index,
        key: KeyId,
        from: usize,
        to: usize,
    ) -> impl Iterator<Item = usize> + 'a {
        let (texts, starts) = index.value_texts(key);
        let start_of = move |value: usize| (starts[value] - starts[0]) as usize;
        // Damaged files can have no texts, fewer than their offsets say, or offsets out of order.
        let sound = starts.get(from..=to).is_some_and(|part| starts[0] <= part[0] && part.is_sorted())
            && start_of(to) <= texts.len();
        let to = if sound { to } else { from };
        let mut value = from;
        std::iter::from_fn(move || {
            while value < to {
                if let Some(scan) = &self.scan {
                    let hit = scan.find_at(&texts[..start_of(to)], start_of(value))?.start();
                    // An empty text shares its start with the next one, which is the one with the hit.
                    let after =
                        starts[value..to].partition_point(|&start| (start - starts[0]) as usize <= hit);
                    value += after - 1;
                }
                let found = value;
                value += 1;
                let text = &texts[start_of(found)..start_of(found + 1)];
                if str::from_utf8(text).is_ok_and(|text| self.is_in(text)) {
                    return Some(found);
                }
            }
            None
        })
    }
}

/// For every lowercase letter, the letters that become it. Taken from the function that compares the
/// texts in the end, because the tables of other libraries can be from another version of Unicode.
static VARIANTS: LazyLock<FxHashMap<char, String>> = LazyLock::new(|| {
    let mut variants: FxHashMap<char, String> = FxHashMap::default();
    for letter in '\0'..=char::MAX {
        let mut buffer = [0; 4];
        let text = &*letter.encode_utf8(&mut buffer);
        let lower = items::lower(text);
        if let Some(first) = lower.chars().next().filter(|_| lower != text) {
            variants.entry(first).or_default().push(letter);
        }
    }
    variants
});

fn scan_pattern(needle: &str) -> Option<Regex> {
    let mut pattern = String::new();
    let mut required = false;
    for letter in needle.chars().take(SCANNED_LETTERS) {
        let plain = regex::escape(letter.encode_utf8(&mut [0; 4]));
        // `İ` is the only letter that becomes two in lowercase: `i` and a dot above. The dot is then
        // part of the letter before it.
        if letter == '\u{307}' {
            pattern.push_str("\u{307}?");
            continue;
        }
        match VARIANTS.get(&letter) {
            Some(others) => pattern.extend(["[", &plain, others, "]"]),
            None => pattern.push_str(&plain),
        }
        required = true;
    }
    // Without a required letter, the pattern would match everywhere.
    required.then(|| Regex::new(&pattern).ok()).flatten()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scan_finds_every_letter_in_both_cases() {
        for upper in '\0'..=char::MAX {
            let mut buffer = [0; 4];
            let text = &*upper.encode_utf8(&mut buffer);
            let lower = items::lower(text);
            if lower == text {
                continue;
            }
            let finder = TextFinder::new(&lower);
            assert!(finder.is_in(text), "{upper:?}");
            let scan = finder.scan.expect("a letter to look for");
            assert!(scan.is_match(text.as_bytes()), "{upper:?} is missed");
            assert!(scan.is_match(lower.as_bytes()), "{lower:?} is missed");
        }
    }

    #[test]
    fn special_letters_match_across_the_scan() {
        for (needle, text) in [
            ("i", "İ"),
            ("i\u{307}s", "İS"),
            ("\u{307}s", "xİs"),
            ("ος", "ΛΟΣ"),
            ("a.b", "xA.By"),
            ("k", "\u{212a}"),
        ] {
            let finder = TextFinder::new(needle);
            assert!(finder.is_in(text), "{needle:?} in {text:?}");
            assert!(finder.scan.is_none_or(|scan| scan.is_match(text.as_bytes())), "{needle:?} in {text:?}");
        }
        assert!(!TextFinder::new("a.b").scan.unwrap().is_match(b"axb"));
    }
}
