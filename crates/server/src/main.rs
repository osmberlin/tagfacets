//! `tagfacets`: build index files and answer questions about them.

mod http;
mod mcp;
mod service;
mod wiki;

use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;

use anyhow::Result;
use clap::{Args, Parser, Subcommand};
use service::Datasets;
use tagfacets_core::query::{self, Page};
use tagfacets_core::{Filter, Index, ObjectType, build};

#[derive(Parser)]
#[command(version, about)]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// Build an index file from an OSM PBF file.
    Build {
        /// The PBF file, for example a Geofabrik extract.
        pbf: PathBuf,
        /// The index file to write.
        out: PathBuf,
        /// Name of the region. Default: the file name of the PBF up to the first `-` or `.`.
        #[arg(long)]
        region: Option<String>,
    },
    /// Serve the HTTP API, the MCP endpoint and the web app.
    Serve {
        /// Folder with index files (`*.tagfacets`). The file name becomes the dataset id.
        #[arg(long, default_value = "data")]
        data: PathBuf,
        /// Folder with the built web app.
        #[arg(long)]
        app: Option<PathBuf>,
        /// Address to listen on.
        #[arg(long, default_value = "127.0.0.1:8080")]
        listen: SocketAddr,
        /// Public host name that MCP clients use. Can be repeated. Local names always work.
        #[arg(long = "host")]
        hosts: Vec<String>,
    },
    /// Speak MCP over standard input and output, for local AI clients.
    Mcp {
        /// Folder with index files (`*.tagfacets`).
        #[arg(long, default_value = "data")]
        data: PathBuf,
    },
    /// Ask one question and print the answer as JSON.
    Query(Query),
}

#[derive(Args)]
struct Query {
    /// The index file.
    index: PathBuf,
    /// Conditions that must all hold, for example `highway=track` `!surface`.
    filters: Vec<Filter>,
    /// Only count objects of this type. Can be repeated.
    #[arg(long = "type")]
    types: Vec<ObjectType>,
    /// Split the result by the values of this key. Give it twice for a cross table.
    #[arg(long, num_args = 1)]
    by: Vec<String>,
    /// Split by the items inside the values, for keys like `traffic_sign`.
    #[arg(long, requires = "by")]
    items: bool,
    /// List the keys that occur on the objects.
    #[arg(long, conflicts_with = "by")]
    keys: bool,
    /// Only list keys or values that contain this text.
    #[arg(long, default_value = "")]
    text: String,
    /// Entries per list.
    #[arg(long, default_value_t = 20)]
    limit: usize,
}

fn main() -> Result<()> {
    match Cli::parse().command {
        Command::Build { pbf, out, region } => {
            let region = region.unwrap_or_else(|| {
                let name = pbf.file_name().unwrap_or_default().to_string_lossy();
                name.split(['-', '.']).next().unwrap_or_default().to_owned()
            });
            build::build(&pbf, &out, &region, |line| eprintln!("{line}"))?;
        }
        Command::Serve { data, app, listen, hosts } => {
            let datasets = Arc::new(Datasets::open(&data)?);
            block_on(http::serve(datasets, app, listen, hosts))?;
        }
        Command::Mcp { data } => block_on(mcp::serve_stdio(Arc::new(Datasets::open(&data)?)))?,
        Command::Query(q) => run_query(&q)?,
    }
    Ok(())
}

fn block_on(task: impl Future<Output = Result<()>>) -> Result<()> {
    tokio::runtime::Builder::new_multi_thread().enable_all().build()?.block_on(task)
}

fn run_query(q: &Query) -> Result<()> {
    let index = Index::open(&q.index)?;
    let started = Instant::now();
    let selection = query::select(&index, &q.types, &q.filters);
    let page = Page { text: &q.text, limit: q.limit };
    let answer = match q.by.as_slice() {
        [] if q.keys => serde_json::to_value(selection.keys(page))?,
        [] => serde_json::json!({ "total": selection.total(), "by_type": selection.by_type() }),
        [key] if q.items => serde_json::to_value(selection.item_breakdown(key, q.limit))?,
        [key] => serde_json::to_value(selection.breakdown(key, page))?,
        [rows, columns, ..] => serde_json::to_value(selection.matrix(rows, columns, q.limit, q.limit))?,
    };
    eprintln!("{:.2} ms", started.elapsed().as_secs_f64() * 1000.0);
    println!("{}", serde_json::to_string_pretty(&answer)?);
    Ok(())
}
