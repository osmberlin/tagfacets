//! Values that hold several items, such as `traffic_sign=DE:240,1022-10`.
//!
//! OSM has no list type. Mappers join items with `;`, `,` or `|`, and some put a country prefix
//! before every item or only before the first one.

use std::borrow::Cow;

/// Split a value into its items: separators `;`, `,` and `|`, without a country prefix like `DE:`,
/// without empty items. Items that only differ in case count as repeated and appear once.
#[must_use]
pub fn split(value: &str) -> Vec<&str> {
    let mut items: Vec<&str> = Vec::new();
    for part in value.split([';', ',', '|']) {
        let item = strip_country(part.trim());
        if !item.is_empty() && !items.iter().any(|other| lower(other) == lower(item)) {
            items.push(item);
        }
    }
    items
}

fn strip_country(item: &str) -> &str {
    let mut item = item;
    // Some values repeat the prefix. After this loop, an item never changes when it is split again.
    while let [a, b, b':', ..] = item.as_bytes()
        && a.is_ascii_uppercase()
        && b.is_ascii_uppercase()
    {
        item = item[3..].trim_start();
    }
    item
}

/// Finds values by their items: `1022-10` is in `DE:240,1022-10`, but not in `DE:1022-101`. Ignores
/// case. Uses [`split`] on both sides, so it finds exactly the values that list the item.
#[derive(Debug)]
pub struct ItemFinder {
    wanted: Vec<String>,
}

impl ItemFinder {
    /// Prepare to look for `item`. If it holds several items, a value must have all of them.
    #[must_use]
    pub fn new(item: &str) -> Self {
        Self { wanted: split(item).into_iter().map(|item| lower(item).into_owned()).collect() }
    }

    /// The longest item to look for. `None` if there is none, and then no value has it.
    pub(crate) fn longest(&self) -> Option<&str> {
        self.wanted.iter().map(String::as_str).max_by_key(|item| item.len())
    }

    /// Whether `value` has the item.
    #[must_use]
    pub fn is_in(&self, value: &str) -> bool {
        // Most values fail this cheap test and need no splitting.
        let text = lower(value);
        if self.wanted.is_empty() || !self.wanted.iter().all(|item| text.contains(item)) {
            return false;
        }
        let items = split(value);
        self.wanted.iter().all(|wanted| items.iter().any(|item| lower(item) == *wanted))
    }
}

/// Lowercase, letter by letter: the result for a part of a text is the same part of the result.
#[must_use]
pub fn lower(text: &str) -> Cow<'_, str> {
    if text.bytes().all(|b| b.is_ascii() && !b.is_ascii_uppercase()) {
        Cow::Borrowed(text)
    } else if text.is_ascii() {
        Cow::Owned(text.to_ascii_lowercase())
    } else {
        // Greek writes a lowercase sigma differently at the end of a word.
        let letters = text.chars().flat_map(char::to_lowercase);
        Cow::Owned(letters.map(|c| if c == 'ς' { 'σ' } else { c }).collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_traffic_signs() {
        assert_eq!(split("DE:240,1022-10"), ["240", "1022-10"]);
        assert_eq!(split("DE: DE:240;DE:"), ["240"]);
        assert_eq!(split("DE:240;DE:1026-35; DE:240"), ["240", "1026-35"]);
        assert_eq!(split("city_limit"), ["city_limit"]);
        assert_eq!(split(" ; "), Vec::<&str>::new());
        assert_eq!(split("de:Berlin"), ["de:Berlin"]);
        assert_eq!(split("Ä:x|ü"), ["Ä:x", "ü"]);
        assert_eq!(split("hazard;HAZARD"), ["hazard"]);
    }

    #[test]
    fn finds_whole_items_only() {
        let sign = ItemFinder::new("1022-10");
        for value in ["1022-10", "DE:240,1022-10", "DE:240;DE:1022-10", "DE:239, 1022-10;250"] {
            assert!(sign.is_in(value), "{value}");
        }
        for value in ["1022-101", "11022-10", "DE:1022-10.1", "1022-10-2", "1022-10[x]", "table_1022-10", ""]
        {
            assert!(!sign.is_in(value), "{value}");
        }
        assert!(ItemFinder::new(" DE:240").is_in("DE:239,240"));
        assert!(ItemFinder::new("240,1022-10").is_in("DE:1022-10;DE:240"));
        assert!(!ItemFinder::new("240,1022-10").is_in("DE:240"));
        assert!(ItemFinder::new("Straße").is_in("weg;straße"));
        assert!(!ItemFinder::new("").is_in("x"));
        assert!(!ItemFinder::new(";").is_in("x"));
    }

    #[test]
    fn lowercase_does_not_depend_on_the_position() {
        assert!(lower("ΟΔΟΣ").contains(&*lower("Σ")));
        assert_eq!(lower("οδος"), lower("ΟΔΟΣ"));
    }
}
