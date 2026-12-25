//! The questions that the HTTP API and the MCP tools share, with their parameters and answers.
//!
//! Unknown parameters are errors: a misspelled `filter` would otherwise give a plausible but wrong
//! number.

use std::path::Path;
use std::sync::Arc;

use anyhow::{Context, Result, ensure};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use tagfacets_core::index::{Meta, PerType};
use tagfacets_core::query::{self, Breakdown, ItemBreakdown, Keys, Matrix, Page, Selection, TagCount, Tags};
use tagfacets_core::{Filter, Index, ObjectType};
use tokio::sync::Semaphore;

use crate::wiki::{KeyDocs, Wiki};

const MAX_LIST: usize = 1000;
const MAX_MATRIX: usize = 50;
const MAX_FILTERS: usize = 20;
/// Questions answered at the same time. Each one already uses all cores; more would only make all of
/// them slower.
const MAX_PARALLEL: usize = 4;

/// All open index files, by dataset id, and the wiki descriptions.
pub struct Datasets {
    indexes: Vec<(String, Index)>,
    wiki: Wiki,
    turns: Arc<Semaphore>,
}

/// Why a question has no answer.
#[derive(Debug, PartialEq, Eq)]
pub enum Error {
    /// No dataset has the id.
    UnknownDataset(String),
    /// A parameter is out of bounds.
    TooMuch(String),
    /// A bug or a damaged file.
    Crashed,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::UnknownDataset(id) => write!(f, "there is no dataset `{id}`"),
            Self::TooMuch(reason) => write!(f, "{reason}"),
            Self::Crashed => write!(f, "the query failed"),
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
    #[schemars(length(max = MAX_FILTERS))]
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
    #[schemars(length(max = MAX_FILTERS))]
    pub filter: Vec<Filter>,
    /// Object types to include. None includes all.
    #[serde(default, rename = "type")]
    pub types: Vec<ObjectType>,
    /// Key to split by.
    pub key: String,
    /// Longest list to return, at most 1000.
    #[serde(default = "default_list")]
    #[schemars(range(max = MAX_LIST))]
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
    #[schemars(length(max = MAX_FILTERS))]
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
    #[schemars(range(max = MAX_LIST))]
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
    #[schemars(length(max = MAX_FILTERS))]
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
    #[schemars(range(max = MAX_MATRIX))]
    pub rows: usize,
    /// Most values to give a column of their own, at most 50.
    #[serde(default = "default_matrix")]
    #[schemars(range(max = MAX_MATRIX))]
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
    #[schemars(length(max = MAX_FILTERS))]
    pub filter: Vec<Filter>,
    /// Object types to include. None includes all.
    #[serde(default, rename = "type")]
    pub types: Vec<ObjectType>,
    /// Only list keys that contain this text, ignoring case.
    #[serde(default)]
    pub text: String,
    /// Longest list to return, at most 1000.
    #[serde(default = "default_list")]
    #[schemars(range(max = MAX_LIST))]
    pub limit: usize,
}

/// Which objects to list the tags of.
#[derive(Debug, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct TagsRequest {
    /// Dataset id.
    pub dataset: String,
    /// Conditions that must all hold. None selects every tagged object.
    #[serde(default)]
    #[schemars(length(max = MAX_FILTERS))]
    pub filter: Vec<Filter>,
    /// Object types to include. None includes all.
    #[serde(default, rename = "type")]
    pub types: Vec<ObjectType>,
    /// Longest list to return, at most 1000.
    #[serde(default = "default_list")]
    #[schemars(range(max = MAX_LIST))]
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
    #[schemars(range(max = MAX_LIST))]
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

/// An answer about selected objects.
#[derive(Debug, Serialize, JsonSchema)]
pub struct About<T> {
    #[serde(flatten)]
    pub answer: T,
    /// Keys in the question that no object in the dataset has. Usually a spelling mistake.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub unknown_keys: Vec<String>,
}

impl Datasets {
    /// Open every `*.tagfacets` file in `folder`. Reports files that cannot be used and skips them.
    pub fn open(folder: &Path) -> Result<Self> {
        let mut datasets = Vec::new();
        for entry in std::fs::read_dir(folder).with_context(|| format!("reading {}", folder.display()))? {
            let path = entry?.path();
            if path.extension().is_some_and(|e| e == "tagfacets") {
                let id = path.file_stem().unwrap_or_default().to_string_lossy().into_owned();
                match Index::open(&path) {
                    Ok(index) => datasets.push((id, index)),
                    Err(error) => eprintln!("skipping {}: {error:#}", path.display()),
                }
            }
        }
        ensure!(
            !datasets.is_empty(),
            "{} holds no usable *.tagfacets file, run `build` first",
            folder.display()
        );
        datasets.sort_by(|(a, _), (b, _)| a.cmp(b));
        let turns = Arc::new(Semaphore::new(MAX_PARALLEL));
        let wiki = Wiki::open(folder).unwrap_or_else(|error| {
            eprintln!("continuing without descriptions: {error:#}");
            Wiki::default()
        });
        Ok(Self { indexes: datasets, wiki, turns })
    }

    /// Answer a question on a thread for computations, when it is its turn.
    pub async fn ask<R, A>(
        self: Arc<Self>,
        request: R,
        answer: fn(&Self, &R) -> Result<A, Error>,
    ) -> Result<A, Error>
    where
        R: Send + 'static,
        A: Send + 'static,
    {
        // A client that gives up while waiting drops this future, and its question is never asked.
        let turn = self.turns.clone().acquire_owned().await.map_err(|_| Error::Crashed)?;
        let task = tokio::task::spawn_blocking(move || {
            let _turn = turn;
            answer(&self, &request)
        });
        task.await.unwrap_or_else(|error| {
            eprintln!("a query crashed: {error}");
            Err(Error::Crashed)
        })
    }

    fn index(&self, id: &str) -> Result<&Index, Error> {
        let found = self.indexes.iter().find(|(name, _)| name == id);
        found.map(|(_, index)| index).ok_or_else(|| Error::UnknownDataset(id.to_owned()))
    }

    fn select(&self, id: &str, types: &[ObjectType], filters: &[Filter]) -> Result<Selection<'_>, Error> {
        at_most("filters", filters.len(), MAX_FILTERS)?;
        Ok(query::select(self.index(id)?, types, filters))
    }

    /// Add the unknown ones among `keys` and the keys of `filters`.
    fn about<T>(&self, id: &str, filters: &[Filter], keys: &[&str], answer: T) -> Result<About<T>, Error> {
        let index = self.index(id)?;
        let mut unknown_keys: Vec<String> = Vec::new();
        for key in filters.iter().map(|f| &*f.key).chain(keys.iter().copied()) {
            if index.find_key(key).is_none() && !unknown_keys.iter().any(|k| k == key) {
                unknown_keys.push(key.to_owned());
            }
        }
        Ok(About { answer, unknown_keys })
    }

    /// All datasets by id.
    pub fn list(&self) -> DatasetList {
        let datasets =
            self.indexes.iter().map(|(id, index)| Dataset { id: id.clone(), meta: index.meta().clone() });
        DatasetList { datasets: datasets.collect() }
    }

    /// Count the selected objects.
    pub fn count(&self, r: &CountRequest) -> Result<About<Count>, Error> {
        let selection = self.select(&r.dataset, &r.types, &r.filter)?;
        let count = Count { total: selection.total(), by_type: selection.by_type() };
        self.about(&r.dataset, &r.filter, &[], count)
    }

    /// Split the selected objects by the values of a key.
    pub fn breakdown(&self, r: &BreakdownRequest) -> Result<About<Breakdown>, Error> {
        let page = page(&r.text, r.limit)?;
        let breakdown = self.select(&r.dataset, &r.types, &r.filter)?.breakdown(&r.key, page);
        self.about(&r.dataset, &r.filter, &[&r.key], breakdown)
    }

    /// Split the selected objects by the items inside the values of a key.
    pub fn items(&self, r: &ItemsRequest) -> Result<About<ItemBreakdown>, Error> {
        at_most("limit", r.limit, MAX_LIST)?;
        let items = self.select(&r.dataset, &r.types, &r.filter)?.item_breakdown(&r.key, r.limit);
        self.about(&r.dataset, &r.filter, &[&r.key], items)
    }

    /// Split the selected objects by the values of two keys.
    pub fn matrix(&self, r: &MatrixRequest) -> Result<About<Matrix>, Error> {
        at_most("rows", r.rows, MAX_MATRIX)?;
        at_most("columns", r.columns, MAX_MATRIX)?;
        let selection = self.select(&r.dataset, &r.types, &r.filter)?;
        let matrix = selection.matrix(&r.row_key, &r.column_key, r.rows, r.columns);
        self.about(&r.dataset, &r.filter, &[&r.row_key, &r.column_key], matrix)
    }

    /// List the keys on the selected objects.
    pub fn keys(&self, r: &KeysRequest) -> Result<About<Keys>, Error> {
        let page = page(&r.text, r.limit)?;
        let keys = self.select(&r.dataset, &r.types, &r.filter)?.keys(page);
        self.about(&r.dataset, &r.filter, &[], keys)
    }

    /// List the most frequent tags on the selected objects.
    pub fn tags(&self, r: &TagsRequest) -> Result<About<Tags>, Error> {
        at_most("limit", r.limit, MAX_LIST)?;
        let tags = self.select(&r.dataset, &r.types, &r.filter)?.tags(r.limit);
        self.about(&r.dataset, &r.filter, &[], tags)
    }

    /// Look up what the OSM wiki says.
    // Wrapped in a `Result` like the other questions, so that all of them share one signature.
    #[allow(clippy::unnecessary_wraps)]
    pub fn docs(&self, r: &DocsRequest) -> Result<KeyDocs, Error> {
        Ok(self.wiki.docs(&r.key, r.value.as_deref()))
    }

    /// Find tags of any key by their value.
    pub fn search(&self, r: &SearchRequest) -> Result<TagList, Error> {
        Ok(TagList { tags: query::search_tags(self.index(&r.dataset)?, page(&r.text, r.limit)?) })
    }
}

fn page(text: &str, limit: usize) -> Result<Page<'_>, Error> {
    at_most("limit", limit, MAX_LIST)?;
    Ok(Page { text, limit })
}

fn at_most(name: &str, value: usize, most: usize) -> Result<(), Error> {
    if value > most {
        Err(Error::TooMuch(format!("`{name}` is {value}, at most {most} work")))
    } else {
        Ok(())
    }
}
