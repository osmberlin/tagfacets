//! Values that hold several items, such as `traffic_sign=DE:240,1022-10`.
//!
//! OSM has no list type. Mappers join items with `;`, `,` or `|`, and some put a country prefix
//! before every item or only before the first one.

use std::borrow::Cow;

/// Split a value into its items: separators `;`, `,` and `|`, without a country prefix like `DE:`,
/// without empty or repeated items.
#[must_use]
pub fn split(value: &str) -> Vec<&str> {
    let mut items: Vec<&str> = Vec::new();
    for part in value.split([';', ',', '|']) {
        let item = strip_country(part.trim());
        if !item.is_empty() && !items.contains(&item) {
            items.push(item);
        }
    }
    items
}

fn strip_country(item: &str) -> &str {
    match item.as_bytes() {
        [a, b, b':', ..] if a.is_ascii_uppercase() && b.is_ascii_uppercase() => {
            item[3..].trim_start()
        }
        _ => item,
    }
}

/// Finds a text as a whole item inside a value: `1022-10` is in `DE:240,1022-10`, but not in
/// `DE:1022-101` and not in `DE:1022-10.1`. Ignores case.
#[derive(Debug)]
pub struct ItemFinder {
    needle: String,
}

impl ItemFinder {
    /// Prepare to look for `item`.
    #[must_use]
    pub fn new(item: &str) -> Self {
        Self {
            needle: item.to_lowercase(),
        }
    }

    /// Whether `value` contains the item.
    #[must_use]
    pub fn is_in(&self, value: &str) -> bool {
        if self.needle.is_empty() {
            return false;
        }
        let value = lower(value);
        let joins = |c: char| c.is_alphanumeric() || c == '.' || c == '-';
        value.match_indices(&self.needle).any(|(at, found)| {
            !value[..at].chars().next_back().is_some_and(joins)
                && !value[at + found.len()..].chars().next().is_some_and(joins)
        })
    }
}

/// Lowercase without an allocation when nothing changes.
#[must_use]
pub fn lower(text: &str) -> Cow<'_, str> {
    if text
        .bytes()
        .all(|b| b.is_ascii() && !b.is_ascii_uppercase())
    {
        Cow::Borrowed(text)
    } else {
        Cow::Owned(text.to_lowercase())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_traffic_signs() {
        assert_eq!(split("DE:240,1022-10"), ["240", "1022-10"]);
        assert_eq!(split("DE:240;DE:1026-35; DE:240"), ["240", "1026-35"]);
        assert_eq!(split("city_limit"), ["city_limit"]);
        assert_eq!(split(" ; "), Vec::<&str>::new());
        assert_eq!(split("de:Berlin"), ["de:Berlin"]);
        assert_eq!(split("Ä:x|ü"), ["Ä:x", "ü"]);
    }

    #[test]
    fn finds_whole_items_only() {
        let sign = ItemFinder::new("1022-10");
        for value in [
            "1022-10",
            "DE:240,1022-10",
            "DE:240;DE:1022-10[x]",
            "DE:239, 1022-10;250",
        ] {
            assert!(sign.is_in(value), "{value}");
        }
        for value in ["1022-101", "11022-10", "DE:1022-10.1", "1022-10-2", ""] {
            assert!(!sign.is_in(value), "{value}");
        }
        assert!(ItemFinder::new("Straße").is_in("alte straße"));
        assert!(!ItemFinder::new("").is_in("x"));
    }
}
