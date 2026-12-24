//! `tagfacets`: build index files and answer questions about them.

use std::path::PathBuf;
use std::time::Instant;

use anyhow::Result;
use clap::{Args, Parser, Subcommand};
use tagfacets_core::{Filter, Index, ObjectType, build, query};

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
        Command::Query(q) => run_query(&q)?,
    }
    Ok(())
}

fn run_query(q: &Query) -> Result<()> {
    let index = Index::open(&q.index)?;
    let started = Instant::now();
    let selection = query::select(&index, &q.types, &q.filters);
    let answer = match q.by.as_slice() {
        [] if q.keys => serde_json::to_value(selection.keys(q.limit))?,
        [] => serde_json::json!({ "total": selection.total(), "by_type": selection.by_type() }),
        [key] if q.items => serde_json::to_value(selection.item_breakdown(key, q.limit))?,
        [key] => serde_json::to_value(selection.breakdown(key, q.limit))?,
        [rows, columns, ..] => {
            serde_json::to_value(selection.matrix(rows, columns, q.limit, q.limit))?
        }
    };
    eprintln!("{:.2} ms", started.elapsed().as_secs_f64() * 1000.0);
    println!("{}", serde_json::to_string_pretty(&answer)?);
    Ok(())
}
