//! The questions that the HTTP API and the MCP tools share, with their parameters and answers.
//!
//! Unknown parameters are errors: a misspelled `filter` would otherwise give a plausible but wrong
//! number.

use std::collections::BTreeMap;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock, Mutex, PoisonError, RwLock};
use std::time::{Duration, Instant, SystemTime};

use anyhow::{Context, Result, ensure};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use tagfacets_core::index::{Meta, PerType};
use tagfacets_core::query::{self, Breakdown, ItemBreakdown, Keys, Matrix, Page, Selection, TagCount, Tags};
use tagfacets_core::{Filter, Index, ObjectType};
use tokio::sync::Semaphore;

use crate::wiki::{KeyDocs, Wiki};

const INDEX_ENDING: &str = ".tagfacets";
const WIKI: &str = "wiki.json";

const MAX_LIST: usize = 1000;
const MAX_MATRIX: usize = 50;
const MAX_FILTERS: usize = 20;
/// Questions answered at the same time. Each one already uses all cores; more would only make all of
/// them slower.
const MAX_PARALLEL: usize = 4;

/// How often to look for new files.
const LOOK_EVERY: Duration = Duration::from_secs(30);
/// How long to wait before reading an unusable file again. It may have been a passing problem.
const RETRY_AFTER: Duration = Duration::from_secs(300);

/// The open index files by dataset id, and the wiki descriptions. Never changes: new files make a new one,
/// see [`Library`].
pub struct Datasets {
    indexes: Vec<(String, Arc<Index>)>,
    wiki: Arc<Wiki>,
    version: String,
}

/// The datasets in a folder. Follows changes in the folder while questions run.
pub struct Library {
    folder: PathBuf,
    current: RwLock<Arc<Datasets>>,
    files: Mutex<BTreeMap<String, KnownFile>>,
    turns: Arc<Semaphore>,
}

/// A file as it was when the server last read it.
struct KnownFile {
    state: Option<FileState>,
    /// The last usable content. Stays when the file is replaced by an unusable one.
    content: Option<Content>,
    /// When reading it failed, if it did.
    failed: Option<Instant>,
}

/// Size, time of change and number of a file. Differs when a file was replaced.
type FileState = (u64, SystemTime, u64);

#[derive(Clone)]
enum Content {
    Index(Arc<Index>),
    /// With a hash of the text.
    Wiki(Arc<Wiki>, u64),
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
    /// The usable ones among `files`.
    fn of(files: &BTreeMap<String, KnownFile>) -> Self {
        let mut indexes = Vec::new();
        let mut wiki = Arc::default();
        let mut version = DefaultHasher::new();
        program_hash().hash(&mut version);
        for (name, file) in files {
            match &file.content {
                Some(Content::Index(index)) => {
                    let id = name.strip_suffix(INDEX_ENDING).unwrap_or(name);
                    (id, index.checksum()).hash(&mut version);
                    indexes.push((id.to_owned(), index.clone()));
                }
                Some(Content::Wiki(found, hash)) => {
                    hash.hash(&mut version);
                    wiki = found.clone();
                }
                None => {}
            }
        }
        Self { indexes, wiki, version: format!("{:016x}", version.finish()) }
    }

    /// Changes whenever an answer could change: with the data, the wiki texts and the program.
    pub fn version(&self) -> &str {
        &self.version
    }

    fn index(&self, id: &str) -> Result<&Index, Error> {
        let found = self.indexes.iter().find(|(name, _)| name == id);
        found.map(|(_, index)| &**index).ok_or_else(|| Error::UnknownDataset(id.to_owned()))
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

impl Library {
    /// Open the datasets in `folder`. Reports files that cannot be used and skips them.
    pub fn open(folder: &Path) -> Result<Self> {
        let mut files = BTreeMap::new();
        read_changes(folder, &mut files)?;
        let datasets = Datasets::of(&files);
        ensure!(
            !datasets.indexes.is_empty(),
            "{} holds no usable *{INDEX_ENDING} file, run `build` first",
            folder.display()
        );
        Ok(Self {
            folder: folder.to_owned(),
            current: RwLock::new(Arc::new(datasets)),
            files: Mutex::new(files),
            turns: Arc::new(Semaphore::new(MAX_PARALLEL)),
        })
    }

    /// The datasets as they are now. Keep the result while answering one question: all of its numbers
    /// then come from the same files.
    pub fn current(&self) -> Arc<Datasets> {
        self.current.read().unwrap_or_else(PoisonError::into_inner).clone()
    }

    /// Take over new, changed and removed files. The current content of a file stays when its replacement
    /// cannot be used. Returns whether anything was taken over.
    pub fn refresh(&self) -> Result<bool> {
        let mut files = self.files.lock().unwrap_or_else(PoisonError::into_inner);
        let changed = read_changes(&self.folder, &mut files)?;
        if changed {
            let datasets = Arc::new(Datasets::of(&files));
            ensure!(!datasets.indexes.is_empty(), "no index file is usable any more, keeping the last ones");
            *self.current.write().unwrap_or_else(PoisonError::into_inner) = datasets;
        }
        Ok(changed)
    }

    /// Call [`Library::refresh`] again and again.
    pub async fn follow(self: Arc<Self>) {
        loop {
            tokio::time::sleep(LOOK_EVERY).await;
            let library = self.clone();
            match tokio::task::spawn_blocking(move || library.refresh()).await {
                Ok(Ok(false)) => {}
                Ok(Ok(true)) => eprintln!("now answering from the new files"),
                Ok(Err(error)) => eprintln!("cannot look for new files: {error:#}"),
                Err(error) => eprintln!("looking for new files crashed: {error}"),
            }
        }
    }

    /// Answer a question about `datasets` on a thread for computations, when it is its turn.
    pub async fn ask<R, A>(
        &self,
        datasets: Arc<Datasets>,
        request: R,
        answer: fn(&Datasets, &R) -> Result<A, Error>,
    ) -> Result<A, Error>
    where
        R: Send + 'static,
        A: Send + 'static,
    {
        // A client that gives up while waiting drops this future, and its question is never asked.
        let turn = self.turns.clone().acquire_owned().await.map_err(|_| Error::Crashed)?;
        let task = tokio::task::spawn_blocking(move || {
            let _turn = turn;
            answer(&datasets, &request)
        });
        task.await.unwrap_or_else(|error| {
            eprintln!("a query crashed: {error}");
            Err(Error::Crashed)
        })
    }
}

/// Read the files in `folder` that are not in `files` as they are now. Returns whether the usable content
/// is another one.
fn read_changes(folder: &Path, files: &mut BTreeMap<String, KnownFile>) -> Result<bool> {
    let mut found = Vec::new();
    for entry in std::fs::read_dir(folder).with_context(|| format!("reading {}", folder.display()))? {
        let name = entry?.file_name().to_string_lossy().into_owned();
        if name.ends_with(INDEX_ENDING) || name == WIKI {
            found.push(name);
        }
    }
    ensure!(found.iter().any(|name| name != WIKI), "{} holds no index file", folder.display());

    let mut changed = false;
    files.retain(|name, file| {
        let stays = found.contains(name);
        changed |= !stays && file.content.is_some();
        stays
    });
    for name in found {
        let path = folder.join(&name);
        let state = state_of(&path);
        let known = files.get(&name);
        if known.is_some_and(|file| {
            file.state == state && file.failed.is_none_or(|since| since.elapsed() < RETRY_AFTER)
        }) {
            continue;
        }
        let file = match read(&path) {
            Ok(content) => {
                changed = true;
                KnownFile { state, content: Some(content), failed: None }
            }
            Err(error) => {
                let previous = known.and_then(|file| file.content.clone());
                let instead =
                    if previous.is_some() { "keeping the one before" } else { "going on without it" };
                eprintln!("{error:#}, {instead}");
                KnownFile { state, content: previous, failed: Some(Instant::now()) }
            }
        };
        files.insert(name, file);
    }
    Ok(changed)
}

/// `None` if the file is not there, for example behind a broken link.
fn state_of(path: &Path) -> Option<FileState> {
    let about = std::fs::metadata(path).ok()?;
    Some((about.len(), about.modified().ok()?, about.ino()))
}

fn read(path: &Path) -> Result<Content> {
    if path.ends_with(WIKI) {
        let (wiki, hash) = Wiki::open(path)?;
        return Ok(Content::Wiki(Arc::new(wiki), hash));
    }
    let index = Index::open(path)?;
    // Reads the whole file, so the first questions also find it in memory.
    index.verify().with_context(|| format!("{} is not a usable index", path.display()))?;
    Ok(Content::Index(Arc::new(index)))
}

/// Differs between builds of this program. A new build may answer the same question differently.
fn program_hash() -> u64 {
    static HASH: LazyLock<u64> = LazyLock::new(|| {
        let mut hash = DefaultHasher::new();
        std::env::current_exe().and_then(std::fs::read).unwrap_or_default().hash(&mut hash);
        hash.finish()
    });
    *HASH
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
