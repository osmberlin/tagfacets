//! The questions that the HTTP API and the MCP tools share, with their parameters and answers.
//!
//! Unknown parameters are errors: a misspelled `filter` would otherwise give a plausible but wrong
//! number.

use std::path::Path;

use anyhow::{Context, Result, ensure};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use tagfacets_core::index::{Meta, PerType};
use tagfacets_core::query::{self, Breakdown, ItemBreakdown, Keys, Matrix, Page, Selection, TagCount};
use tagfacets_core::{Filter, Index, ObjectType};

use crate::wiki::{KeyDocs, Wiki};

const MAX_LIST: usize = 1000;
const MAX_MATRIX: usize = 50;

/// All open index files, by dataset id, and the wiki descriptions.
pub struct Datasets {
    indexes: Vec<(String, Index)>,
    wiki: Wiki,
}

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

/// Which objects to split by the items in the values of a key.
#[derive(Debug, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ItemsRequest {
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
    /// Only list values that contain this text, ignoring case.
    #[serde(default)]
    pub text: String,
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
    /// Only list keys that contain this text, ignoring case.
    #[serde(default)]
    pub text: String,
    /// Longest list to return, at most 1000.
    #[serde(default = "default_list")]
    pub limit: usize,
}

/// Which tags to find.
#[derive(Debug, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SearchRequest {
    /// Dataset id.
    pub dataset: String,
    /// Text inside the value, ignoring case.
    pub text: String,
    /// Longest list to return, at most 1000.
    #[serde(default = "default_list")]
    pub limit: usize,
}

/// Which key or tag to explain.
#[derive(Debug, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct DocsRequest {
    /// The key.
    pub key: String,
    /// Only this value. Without it, all documented values.
    #[serde(default)]
    pub value: Option<String>,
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
        Ok(Self { indexes: datasets, wiki: Wiki::open(folder)? })
    }

    fn index(&self, id: &str) -> Result<&Index, Error> {
        let found = self.indexes.iter().find(|(name, _)| name == id);
        found.map(|(_, index)| index).ok_or_else(|| Error::UnknownDataset(id.to_owned()))
    }

    fn select(&self, id: &str, types: &[ObjectType], filters: &[Filter]) -> Result<Selection<'_>, Error> {
        Ok(query::select(self.index(id)?, types, filters))
    }

    /// All datasets by id.
    pub fn list(&self) -> DatasetList {
        let datasets =
            self.indexes.iter().map(|(id, index)| Dataset { id: id.clone(), meta: index.meta().clone() });
        DatasetList { datasets: datasets.collect() }
    }

    /// Count the selected objects.
    pub fn count(&self, r: &CountRequest) -> Result<Count, Error> {
        let selection = self.select(&r.dataset, &r.types, &r.filter)?;
        Ok(Count { total: selection.total(), by_type: selection.by_type() })
    }

    /// Split the selected objects by the values of a key.
    pub fn breakdown(&self, r: &BreakdownRequest) -> Result<Breakdown, Error> {
        Ok(self.select(&r.dataset, &r.types, &r.filter)?.breakdown(&r.key, page(&r.text, r.limit)))
    }

    /// Split the selected objects by the items inside the values of a key.
    pub fn items(&self, r: &ItemsRequest) -> Result<ItemBreakdown, Error> {
        Ok(self.select(&r.dataset, &r.types, &r.filter)?.item_breakdown(&r.key, r.limit.min(MAX_LIST)))
    }

    /// Split the selected objects by the values of two keys.
    pub fn matrix(&self, r: &MatrixRequest) -> Result<Matrix, Error> {
        let selection = self.select(&r.dataset, &r.types, &r.filter)?;
        Ok(selection.matrix(&r.row_key, &r.column_key, r.rows.min(MAX_MATRIX), r.columns.min(MAX_MATRIX)))
    }

    /// List the keys on the selected objects.
    pub fn keys(&self, r: &KeysRequest) -> Result<Keys, Error> {
        Ok(self.select(&r.dataset, &r.types, &r.filter)?.keys(page(&r.text, r.limit)))
    }

    /// Look up what the OSM wiki says.
    // Wrapped in a `Result` like the other questions, so that all of them share one signature.
    #[allow(clippy::unnecessary_wraps)]
    pub fn docs(&self, r: &DocsRequest) -> Result<KeyDocs, Error> {
        Ok(self.wiki.docs(&r.key, r.value.as_deref()))
    }

    /// Find tags of any key by their value.
    pub fn search(&self, r: &SearchRequest) -> Result<TagList, Error> {
        Ok(TagList { tags: query::search_tags(self.index(&r.dataset)?, page(&r.text, r.limit)) })
    }
}

fn page(text: &str, limit: usize) -> Page<'_> {
    Page { text, limit: limit.min(MAX_LIST) }
}
