//! Conditions on one key, with a text form that the API, the MCP tools and page URLs share.
//!
//! | Text | Meaning |
//! | --- | --- |
//! | `surface` or `surface=*` | has the key |
//! | `!surface` | lacks the key |
//! | `surface=gravel\|dirt` | value is one of these |
//! | `surface!=gravel\|dirt` | has the key, value is none of these |
//! | `name~brücke` | value contains the text, ignoring case |
//! | `traffic_sign^1022-10` | value contains this as a whole item, ignoring case |
//!
//! A backslash makes the next character literal, for example `ref=A\|B`.

use std::fmt;
use std::str::FromStr;

use serde::{Deserialize, Serialize};

/// What the value of a key must look like.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Matcher {
    /// The key is present.
    Exists,
    /// The key is absent.
    Missing,
    /// The value is one of these.
    In(Vec<String>),
    /// The key is present and its value is none of these.
    NotIn(Vec<String>),
    /// The value contains this text, ignoring case.
    Contains(String),
    /// The value contains this text as a whole item, see [`crate::items::ItemFinder`].
    HasItem(String),
}

/// A condition on one key. Serialized as its text form.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct Filter {
    /// The OSM key.
    pub key: String,
    /// The condition on its value.
    pub matcher: Matcher,
}

impl TryFrom<String> for Filter {
    type Error = ParseError;

    fn try_from(text: String) -> Result<Self, ParseError> {
        text.parse()
    }
}

impl From<Filter> for String {
    fn from(filter: Filter) -> Self {
        filter.to_string()
    }
}

#[cfg(feature = "schema")]
impl schemars::JsonSchema for Filter {
    fn schema_name() -> std::borrow::Cow<'static, str> {
        "Filter".into()
    }

    fn json_schema(_: &mut schemars::SchemaGenerator) -> schemars::Schema {
        schemars::json_schema!({
            "type": "string",
            "description": "One condition on one key. `surface`: has the key. `!surface`: lacks the key. \
                `surface=gravel|dirt`: value is one of these. `surface!=gravel|dirt`: has the key with another \
                value. `name~bridge`: value contains the text, ignoring case. `traffic_sign^1022-10`: value \
                contains this as a whole item, as in `DE:240,1022-10`. A backslash makes the next character \
                literal.",
            "examples": ["highway=track", "!surface", "surface=gravel|dirt", "traffic_sign^1022-10"]
        })
    }
}

/// Why a filter text is not valid.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ParseError {
    text: String,
    reason: &'static str,
}

impl fmt::Display for ParseError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "invalid filter `{}`: {}", self.text, self.reason)
    }
}

impl std::error::Error for ParseError {}

/// Split off everything up to the first character for which `stop` holds, resolving escapes.
fn take_until(text: &str, stop: impl Fn(char) -> bool) -> (String, &str) {
    let mut out = String::new();
    let mut chars = text.char_indices();
    while let Some((at, c)) = chars.next() {
        if c == '\\' {
            out.push(chars.next().map_or('\\', |(_, next)| next));
        } else if stop(c) {
            return (out, &text[at..]);
        } else {
            out.push(c);
        }
    }
    (out, "")
}

fn split_values(mut text: &str) -> Vec<String> {
    let mut values = Vec::new();
    loop {
        let (value, rest) = take_until(text, |c| c == '|');
        values.push(value);
        match rest.strip_prefix('|') {
            Some(rest) => text = rest,
            None => return values,
        }
    }
}

impl FromStr for Filter {
    type Err = ParseError;

    fn from_str(text: &str) -> Result<Self, ParseError> {
        let error = |reason| ParseError { text: text.to_owned(), reason };
        let (negated, body) = text.strip_prefix('!').map_or((false, text), |rest| (true, rest));
        let (key, rest) = take_until(body, |c| matches!(c, '=' | '!' | '~' | '^'));
        if key.is_empty() {
            return Err(error("the key is empty"));
        }
        let matcher = if negated {
            if !rest.is_empty() {
                return Err(error("`!key` takes no value, use `key!=value`"));
            }
            Matcher::Missing
        } else if rest.is_empty() || rest == "=*" {
            Matcher::Exists
        } else if let Some(values) = rest.strip_prefix("!=") {
            Matcher::NotIn(split_values(values))
        } else if let Some(values) = rest.strip_prefix('=') {
            Matcher::In(split_values(values))
        } else if let Some(needle) = rest.strip_prefix('~') {
            Matcher::Contains(take_until(needle, |_| false).0)
        } else if let Some(item) = rest.strip_prefix('^') {
            Matcher::HasItem(take_until(item, |_| false).0)
        } else {
            return Err(error("expected `=`, `!=`, `~` or `^` after the key"));
        };
        if matches!(&matcher, Matcher::Contains(s) | Matcher::HasItem(s) if s.trim().is_empty()) {
            return Err(error("the search text is empty"));
        }
        Ok(Self { key, matcher })
    }
}

fn escape(text: &str, special: &[char]) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        if c == '\\' || special.contains(&c) {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

impl fmt::Display for Filter {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let key = escape(&self.key, &['=', '!', '~', '^']);
        let list = |values: &[String]| values.iter().map(|v| escape(v, &['|'])).collect::<Vec<_>>().join("|");
        match &self.matcher {
            Matcher::Exists => write!(f, "{key}"),
            Matcher::Missing => write!(f, "!{key}"),
            // `key=*` means "has the key", so a literal star needs the escape.
            Matcher::In(values) if values.len() == 1 && values[0] == "*" => write!(f, "{key}=\\*"),
            Matcher::In(values) => write!(f, "{key}={}", list(values)),
            Matcher::NotIn(values) => write!(f, "{key}!={}", list(values)),
            Matcher::Contains(text) => write!(f, "{key}~{}", escape(text, &[])),
            Matcher::HasItem(item) => write!(f, "{key}^{}", escape(item, &[])),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(text: &str) -> Filter {
        text.parse().unwrap()
    }

    #[test]
    fn parses_every_form() {
        let values = |v: &[&str]| v.iter().map(|s| (*s).to_owned()).collect::<Vec<_>>();
        assert_eq!(parse("surface").matcher, Matcher::Exists);
        assert_eq!(parse("surface=*").matcher, Matcher::Exists);
        assert_eq!(parse("!surface").matcher, Matcher::Missing);
        assert_eq!(parse("surface=a|b").matcher, Matcher::In(values(&["a", "b"])));
        assert_eq!(parse("surface!=a").matcher, Matcher::NotIn(values(&["a"])));
        assert_eq!(parse("name~A=b").matcher, Matcher::Contains("A=b".into()));
        assert_eq!(parse("traffic_sign^1022-10").matcher, Matcher::HasItem("1022-10".into()));
        assert_eq!(parse("oneway:bicycle=no").key, "oneway:bicycle");
        assert_eq!(parse(r"ref=A\|B|C").matcher, Matcher::In(values(&["A|B", "C"])));
        assert_eq!(parse("url=http://x?a=b!").matcher, Matcher::In(values(&["http://x?a=b!"])));
    }

    #[test]
    fn rejects_invalid_text() {
        for text in ["", "!", "=x", "!a=b", "a!b", "name~", "name^ "] {
            assert!(text.parse::<Filter>().is_err(), "{text}");
        }
    }

    #[test]
    fn text_form_round_trips() {
        for key in ["a", "a=b", "!x", "k~^", r"back\slash"] {
            let list = vec!["x|y".to_owned(), String::new(), r"\".to_owned()];
            for matcher in [
                Matcher::Exists,
                Matcher::Missing,
                Matcher::In(list.clone()),
                Matcher::In(vec!["*".into()]),
                Matcher::NotIn(list.clone()),
                Matcher::Contains(r"a|\b".into()),
                Matcher::HasItem("1=2".into()),
            ] {
                let filter = Filter { key: key.into(), matcher };
                assert_eq!(parse(&filter.to_string()), filter, "{filter}");
            }
        }
    }
}
