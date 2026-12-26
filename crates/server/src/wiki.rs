//! What the OSM wiki says about keys and tags, from `wiki.json` next to the index files.
//!
//! `app/scripts/import-wiki.ts` makes that file from the Taginfo downloads. The file is optional:
//! without it the server answers all counting questions and knows no descriptions.

use std::collections::HashMap;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::Path;

use anyhow::{Context, Result};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

/// The whole file.
#[derive(Debug, Default, Deserialize)]
pub struct Wiki {
    keys: HashMap<String, KeyEntry>,
}

#[derive(Debug, Deserialize)]
struct KeyEntry {
    #[serde(flatten)]
    entry: Entry,
    values: HashMap<String, Entry>,
}

/// What is known about one key or tag.
#[derive(Clone, Debug, Default, Deserialize, Serialize, JsonSchema)]
pub struct Entry {
    /// Approval status on the wiki, for example `approved`, `in use` or `deprecated`.
    pub status: Option<String>,
    /// Number of projects that list the key or tag on Taginfo.
    pub projects: u32,
    /// The English page.
    pub en: Option<Page>,
    /// The German page.
    pub de: Option<Page>,
}

/// One wiki page.
#[derive(Clone, Debug, Deserialize, Serialize, JsonSchema)]
pub struct Page {
    /// Page name. The address is `https://wiki.openstreetmap.org/wiki/` followed by it.
    pub title: String,
    /// Short description. Empty if the page has none.
    pub description: String,
}

/// What the wiki says about a key and its values.
#[derive(Debug, Default, Serialize, JsonSchema)]
pub struct KeyDocs {
    /// The key itself. Null if it has no page.
    pub key: Option<Entry>,
    /// Documented values.
    pub values: HashMap<String, Entry>,
}

impl Wiki {
    /// Read a `wiki.json`. The number differs when its content does.
    pub fn open(path: &Path) -> Result<(Self, u64)> {
        let text = std::fs::read(path).with_context(|| format!("reading {}", path.display()))?;
        let mut hash = DefaultHasher::new();
        text.hash(&mut hash);
        let wiki = serde_json::from_slice(&text)
            .with_context(|| format!("{} has the wrong form", path.display()))?;
        Ok((wiki, hash.finish()))
    }

    /// Look up a key: all its values, or only `value`.
    pub fn docs(&self, key: &str, value: Option<&str>) -> KeyDocs {
        let Some(found) = self.keys.get(key) else { return KeyDocs::default() };
        let has_page = found.entry.en.is_some() || found.entry.de.is_some();
        let wanted = found.values.iter().filter(|(name, _)| value.is_none_or(|v| v == *name));
        KeyDocs {
            key: has_page.then(|| found.entry.clone()),
            values: wanted.map(|(name, entry)| (name.clone(), entry.clone())).collect(),
        }
    }
}
