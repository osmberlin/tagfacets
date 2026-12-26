//! `tagfacets`: build index files and answer questions about them.

mod http;
mod mcp;
mod service;
mod wiki;

use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;

use anyhow::{Result, ensure};
use clap::{Args, Parser, Subcommand};
use service::Library;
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
        /// Name of the region. Default: the file name of the PBF without its ending, `-latest` or date.
        #[arg(long)]
        region: Option<String>,
    },
    /// Read a whole index file and check that it is not damaged, for example after copying it.
    Verify {
        /// The index file.
        index: PathBuf,
    },
    /// Serve the HTTP API, the MCP endpoint and the web app.
    Serve {
        /// Folder with index files (`*.tagfacets`). The file name becomes the dataset id. New files are
        /// used without a restart. Replace a file by renaming, never write into it.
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
    /// List the most frequent tags on the objects.
    #[arg(long, conflicts_with_all = ["by", "keys", "text"])]
    tags: bool,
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
            let region = region.unwrap_or_else(|| region_of(&pbf));
            build::build(&pbf, &out, &region, |line| eprintln!("{line}"))?;
        }
        Command::Verify { index } => Index::open(&index)?.verify()?,
        Command::Serve { data, app, listen, hosts } => {
            let library = Arc::new(Library::open(&data)?);
            block_on(http::serve(library, app, listen, hosts))?;
        }
        Command::Mcp { data } => block_on(mcp::serve_stdio(Arc::new(Library::open(&data)?)))?,
        Command::Query(q) => run_query(&q)?,
    }
    Ok(())
}

/// `baden-wuerttemberg-latest.osm.pbf` → `baden-wuerttemberg`
fn region_of(pbf: &Path) -> String {
    let name = pbf.file_name().unwrap_or_default().to_string_lossy();
    let name = name.split('.').next().unwrap_or_default();
    let is_version = |part: &str| part == "latest" || part.bytes().all(|b| b.is_ascii_digit());
    let mut region = name;
    while let Some((start, end)) = region.rsplit_once('-')
        && is_version(end)
    {
        region = start;
    }
    region.to_owned()
}

fn block_on(task: impl Future<Output = Result<()>>) -> Result<()> {
    tokio::runtime::Builder::new_multi_thread().enable_all().build()?.block_on(task)
}

fn run_query(q: &Query) -> Result<()> {
    ensure!(q.by.len() <= 2, "a cross table has two keys, but `--by` is there {} times", q.by.len());
    ensure!(!q.items || q.by.len() == 1, "`--items` works with one `--by`");
    ensure!(!q.items || q.text.is_empty(), "`--text` does not work with `--items`");
    let index = Index::open(&q.index)?;
    for key in q.filters.iter().map(|f| &f.key).chain(&q.by) {
        if index.find_key(key).is_none() {
            eprintln!("no object has the key `{key}`");
        }
    }
    let started = Instant::now();
    let selection = query::select(&index, &q.types, &q.filters);
    let page = Page { text: &q.text, limit: q.limit };
    let answer = match q.by.as_slice() {
        [] if q.keys => serde_json::to_value(selection.keys(page))?,
        [] if q.tags => serde_json::to_value(selection.tags(q.limit))?,
        [] => serde_json::json!({ "total": selection.total(), "by_type": selection.by_type() }),
        [key] if q.items => serde_json::to_value(selection.item_breakdown(key, q.limit))?,
        [key] => serde_json::to_value(selection.breakdown(key, page))?,
        [rows, columns, ..] => serde_json::to_value(selection.matrix(rows, columns, q.limit, q.limit))?,
    };
    eprintln!("{:.2} ms", started.elapsed().as_secs_f64() * 1000.0);
    println!("{}", serde_json::to_string_pretty(&answer)?);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_the_region_after_the_file() {
        for (file, region) in [
            ("data/berlin-latest.osm.pbf", "berlin"),
            ("baden-wuerttemberg-latest.osm.pbf", "baden-wuerttemberg"),
            ("germany-261224.osm.pbf", "germany"),
            ("germany-2026-12-01.osm.pbf", "germany"),
            ("ile-de-france.pbf", "ile-de-france"),
        ] {
            assert_eq!(region_of(Path::new(file)), region);
        }
    }
}
