//! The MCP server: the same questions as the HTTP API, as tools for AI clients.

use std::sync::Arc;

use anyhow::Result;
use rmcp::handler::server::wrapper::{Json, Parameters};
use rmcp::transport::streamable_http_server::session::local::LocalSessionManager;
use rmcp::transport::{StreamableHttpServerConfig, StreamableHttpService};
use rmcp::{ServerHandler, ServiceExt, tool, tool_handler, tool_router};
use tagfacets_core::query::{Breakdown, ItemBreakdown, Keys, Matrix, Tags};

use crate::service::{
    About, BreakdownRequest, Count, CountRequest, DatasetList, Datasets, DocsRequest, Error, ItemsRequest,
    KeysRequest, Library, MatrixRequest, SearchRequest, TagList, TagsRequest,
};
use crate::wiki::KeyDocs;

/// Answers MCP requests from the open datasets.
#[derive(Clone)]
pub struct Tools {
    library: Arc<Library>,
}

type Answer<T> = Result<Json<T>, String>;

impl Tools {
    async fn ask<R, A>(&self, request: R, answer: fn(&Datasets, &R) -> Result<A, Error>) -> Answer<A>
    where
        R: Send + 'static,
        A: Send + 'static,
    {
        let answer = self.library.ask(self.library.current(), request, answer).await;
        answer.map(Json).map_err(|error| match error {
            Error::UnknownDataset(_) => format!("{error}, see list_datasets"),
            _ => error.to_string(),
        })
    }
}

#[tool_router]
impl Tools {
    /// List the datasets: region, time of the data, and number of objects.
    #[tool(annotations(read_only_hint = true, open_world_hint = false))]
    async fn list_datasets(&self) -> Json<DatasetList> {
        Json(self.library.current().list())
    }

    /// Count the objects that match any combination of tag conditions.
    #[tool(annotations(read_only_hint = true, open_world_hint = false))]
    async fn count_objects(&self, Parameters(request): Parameters<CountRequest>) -> Answer<About<Count>> {
        self.ask(request, Datasets::count).await
    }

    /// Split the matching objects by the values of one key, for example all tracks by `surface`.
    /// Also tells how many lack the key.
    #[tool(annotations(read_only_hint = true, open_world_hint = false))]
    async fn split_by_key(
        &self,
        Parameters(request): Parameters<BreakdownRequest>,
    ) -> Answer<About<Breakdown>> {
        self.ask(request, Datasets::breakdown).await
    }

    /// Like `split_by_key`, but for keys that join several items in one value, such as
    /// `traffic_sign=DE:240,1022-10`. Counts each item on its own.
    #[tool(annotations(read_only_hint = true, open_world_hint = false))]
    async fn split_by_item(
        &self,
        Parameters(request): Parameters<ItemsRequest>,
    ) -> Answer<About<ItemBreakdown>> {
        self.ask(request, Datasets::items).await
    }

    /// Cross table of two keys over the matching objects, for example `surface` against
    /// `smoothness` for all cycleways.
    #[tool(annotations(read_only_hint = true, open_world_hint = false))]
    async fn cross_table(&self, Parameters(request): Parameters<MatrixRequest>) -> Answer<About<Matrix>> {
        self.ask(request, Datasets::matrix).await
    }

    /// List which keys occur on the matching objects, and how often. Without `filter` it searches all
    /// keys, for example with `text` set to `cycleway`. Also tells how many of the objects have no other
    /// key than those in `filter`.
    #[tool(annotations(read_only_hint = true, open_world_hint = false))]
    async fn keys_on_objects(&self, Parameters(request): Parameters<KeysRequest>) -> Answer<About<Keys>> {
        self.ask(request, Datasets::keys).await
    }

    /// List the most frequent tags on the matching objects, for example what mappers add to
    /// `highway=footway`.
    #[tool(annotations(read_only_hint = true, open_world_hint = false))]
    async fn tags_on_objects(&self, Parameters(request): Parameters<TagsRequest>) -> Answer<About<Tags>> {
        self.ask(request, Datasets::tags).await
    }

    /// Find tags by a part of their value when the key is not known. To search the values of one key,
    /// use `split_by_key` with `text`.
    #[tool(annotations(read_only_hint = true, open_world_hint = false))]
    async fn search_tags(&self, Parameters(request): Parameters<SearchRequest>) -> Answer<TagList> {
        self.ask(request, Datasets::search).await
    }

    /// Look up what the OSM wiki says about a key and its values: short descriptions in English and
    /// German, approval status, and how many projects use it.
    #[tool(annotations(read_only_hint = true, open_world_hint = false))]
    async fn explain_key(&self, Parameters(request): Parameters<DocsRequest>) -> Answer<KeyDocs> {
        self.ask(request, Datasets::docs).await
    }
}

#[tool_handler(
    name = "tagfacets",
    instructions = "Exact counts of OpenStreetMap objects for any combination of tags. Start with \
        list_datasets for the dataset ids. Conditions are texts like `highway=track` or `!surface`; the \
        schema of `filter` lists all forms. Data from OpenStreetMap contributors, ODbL."
)]
impl ServerHandler for Tools {}

/// The MCP endpoint for the HTTP server. `hosts` are allowed in addition to local names.
pub fn http_service(
    library: Arc<Library>,
    hosts: Vec<String>,
) -> StreamableHttpService<Tools, LocalSessionManager> {
    let mut config = StreamableHttpServerConfig::default();
    // Every request stands on its own, so there is no session to keep.
    config.legacy_session_mode = false;
    config.json_response = true;
    config.allowed_hosts.extend(hosts);
    StreamableHttpService::new(move || Ok(Tools { library: library.clone() }), Arc::default(), config)
}

/// Speak MCP over standard input and output until the client disconnects.
pub async fn serve_stdio(library: Arc<Library>) -> Result<()> {
    tokio::spawn(library.clone().follow());
    Tools { library }.serve(rmcp::transport::stdio()).await?.waiting().await?;
    Ok(())
}
