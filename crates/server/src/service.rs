//! The questions that the HTTP API and the MCP tools share, with their parameters and answers.
//!
//! Unknown parameters are errors: a misspelled `filter` would otherwise give a plausible but wrong
//! number.

use std::path::Path;

use anyhow::{Context, Result, ensure};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use tagfacets_core::index::{Meta, PerType};
use tagfacets_core::query::{self, Breakdown, ItemBreakdown, KeyCount, Keys, Matrix, Selection, TagCount};
use tagfacets_core::{Filter, Index, ObjectType};

const MAX_LIST: usize = 1000;
const MAX_MATRIX: usize = 50;

/// All open index files, by dataset id.
pub struct Datasets(Vec<(String, Index)>);

/// Why a question has no answer.
#[derive(Debug, PartialEq, Eq)]
pub enum Error {
    /// No dataset has the id.
    UnknownDataset(String),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::UnknownDataset(id) => write!(f, "there is no dataset `{id}`"),
        }
    }
}

/// One dataset: a region at a point in time.
#[derive(Debug, Serialize, JsonSchema)]
pub struct Dataset {
    /// Id to pass as `dataset`.
    pub id: String,
    #[serde(flatten)]
    pub meta: Meta,
}

/// The available datasets.
#[derive(Debug, Serialize, JsonSchema)]
pub struct DatasetList {
    pub datasets: Vec<Dataset>,
}

/// Which objects to count.
#[derive(Debug, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CountRequest {
    /// Dataset id.
    pub dataset: String,
    /// Conditions that must all hold. None selects every tagged object.
    #[serde(default)]
    pub filter: Vec<Filter>,
    /// Object types to include. None includes all.
    #[serde(default, rename = "type")]
    pub types: Vec<ObjectType>,
}

/// Which objects to split, and by which key.
#[derive(Debug, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct BreakdownRequest {
    /// Dataset id.
    pub dataset: String,
    /// Conditions that must all hold. None selects every tagged object.
    #[serde(default)]
    pub filter: Vec<Filter>,
    /// Object types to include. None includes all.
    #[serde(default, rename = "type")]
    pub types: Vec<ObjectType>,
    /// Key to split by.
    pub key: String,
    /// Longest list to return, at most 1000.
    #[serde(default = "default_list")]
    pub limit: usize,
}

/// Which objects to split, and by which two keys.
#[derive(Debug, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct MatrixRequest {
    /// Dataset id.
    pub dataset: String,
    /// Conditions that must all hold. None selects every tagged object.
    #[serde(default)]
    pub filter: Vec<Filter>,
    /// Object types to include. None includes all.
    #[serde(default, rename = "type")]
    pub types: Vec<ObjectType>,
    /// Key for the rows.
    pub row_key: String,
    /// Key for the columns.
    pub column_key: String,
    /// Most values to give a row of their own, at most 50.
    #[serde(default = "default_matrix")]
    pub rows: usize,
    /// Most values to give a column of their own, at most 50.
    #[serde(default = "default_matrix")]
    pub columns: usize,
}

/// Which objects to list the keys of.
#[derive(Debug, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct KeysRequest {
    /// Dataset id.
    pub dataset: String,
    /// Conditions that must all hold. None selects every tagged object.
    #[serde(default)]
    pub filter: Vec<Filter>,
    /// Object types to include. None includes all.
    #[serde(default, rename = "type")]
    pub types: Vec<ObjectType>,
    /// Longest list to return, at most 1000.
    #[serde(default = "default_list")]
    pub limit: usize,
}

/// Which keys to find.
#[derive(Debug, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SearchKeysRequest {
    /// Dataset id.
    pub dataset: String,
    /// Text inside the key, ignoring case. Empty lists the most frequent keys.
    #[serde(default)]
    pub text: String,
    /// Longest list to return, at most 1000.
    #[serde(default = "default_list")]
    pub limit: usize,
}

/// Which values to find.
#[derive(Debug, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SearchValuesRequest {
    /// Dataset id.
    pub dataset: String,
    /// Text inside the value, ignoring case. Empty lists the most frequent values.
    #[serde(default)]
    pub text: String,
    /// Only look at this key. Without it, all keys.
    #[serde(default)]
    pub key: Option<String>,
    /// Longest list to return, at most 1000.
    #[serde(default = "default_list")]
    pub limit: usize,
}

fn default_list() -> usize {
    20
}

fn default_matrix() -> usize {
    10
}

/// Number of selected objects.
#[derive(Debug, Serialize, JsonSchema)]
pub struct Count {
    /// Selected objects.
    pub total: u64,
    /// Selected objects by type.
    pub by_type: PerType,
}

/// Keys that match a search.
#[derive(Debug, Serialize, JsonSchema)]
pub struct KeyList {
    pub keys: Vec<KeyCount>,
}

/// Tags that match a search.
#[derive(Debug, Serialize, JsonSchema)]
pub struct TagList {
    pub tags: Vec<TagCount>,
}

impl Datasets {
    /// Open every `*.tagfacets` file in `folder`.
    pub fn open(folder: &Path) -> Result<Self> {
        let mut datasets = Vec::new();
        for entry in std::fs::read_dir(folder).with_context(|| format!("reading {}", folder.display()))? {
            let path = entry?.path();
            if path.extension().is_some_and(|e| e == "tagfacets") {
                let id = path.file_stem().unwrap_or_default().to_string_lossy().into_owned();
                datasets.push((id, Index::open(&path)?));
            }
        }
        ensure!(!datasets.is_empty(), "{} holds no *.tagfacets file, run `build` first", folder.display());
        datasets.sort_by(|(a, _), (b, _)| a.cmp(b));
        Ok(Self(datasets))
    }

    fn index(&self, id: &str) -> Result<&Index, Error> {
        let found = self.0.iter().find(|(name, _)| name == id);
        found.map(|(_, index)| index).ok_or_else(|| Error::UnknownDataset(id.to_owned()))
    }

    fn select(&self, id: &str, types: &[ObjectType], filters: &[Filter]) -> Result<Selection<'_>, Error> {
        Ok(query::select(self.index(id)?, types, filters))
    }

    /// All datasets by id.
    pub fn list(&self) -> DatasetList {
        let datasets =
            self.0.iter().map(|(id, index)| Dataset { id: id.clone(), meta: index.meta().clone() });
        DatasetList { datasets: datasets.collect() }
    }

    /// Count the selected objects.
    pub fn count(&self, r: &CountRequest) -> Result<Count, Error> {
        let selection = self.select(&r.dataset, &r.types, &r.filter)?;
        Ok(Count { total: selection.total(), by_type: selection.by_type() })
    }

    /// Split the selected objects by the values of a key.
    pub fn breakdown(&self, r: &BreakdownRequest) -> Result<Breakdown, Error> {
        Ok(self.select(&r.dataset, &r.types, &r.filter)?.breakdown(&r.key, r.limit.min(MAX_LIST)))
    }

    /// Split the selected objects by the items inside the values of a key.
    pub fn items(&self, r: &BreakdownRequest) -> Result<ItemBreakdown, Error> {
        Ok(self.select(&r.dataset, &r.types, &r.filter)?.item_breakdown(&r.key, r.limit.min(MAX_LIST)))
    }

    /// Split the selected objects by the values of two keys.
    pub fn matrix(&self, r: &MatrixRequest) -> Result<Matrix, Error> {
        let selection = self.select(&r.dataset, &r.types, &r.filter)?;
        Ok(selection.matrix(&r.row_key, &r.column_key, r.rows.min(MAX_MATRIX), r.columns.min(MAX_MATRIX)))
    }

    /// List the keys on the selected objects.
    pub fn keys(&self, r: &KeysRequest) -> Result<Keys, Error> {
        Ok(self.select(&r.dataset, &r.types, &r.filter)?.keys(r.limit.min(MAX_LIST)))
    }

    /// Find keys by text.
    pub fn search_keys(&self, r: &SearchKeysRequest) -> Result<KeyList, Error> {
        let index = self.index(&r.dataset)?;
        Ok(KeyList { keys: query::search_keys(index, &r.text, r.limit.min(MAX_LIST)) })
    }

    /// Find values by text.
    pub fn search_values(&self, r: &SearchValuesRequest) -> Result<TagList, Error> {
        let index = self.index(&r.dataset)?;
        Ok(TagList { tags: query::search_values(index, r.key.as_deref(), &r.text, r.limit.min(MAX_LIST)) })
    }
}
