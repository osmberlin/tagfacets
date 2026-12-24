# Development

## Layout

| Path                | What                                                                          |
| ------------------- | ----------------------------------------------------------------------------- |
| `crates/core`       | builds and reads index files, answers questions; knows nothing about HTTP      |
| `crates/server`     | the `tagfacets` program: command line, HTTP API, MCP                           |
| `app`               | web app: React, TanStack Router and Query, Tailwind, Paraglide                 |
| `testdata`          | examples that Rust and TypeScript both test against                            |
| `scripts`           | checks on real data                                                            |
| `data`              | index files and `wiki.json`, not in Git                                        |

`crates/server/src/service.rs` holds every question once, with its parameters and answer. `http.rs` and `mcp.rs` only connect it to the outside. A new question goes into `core/src/query.rs`, then `service.rs`, then one line in each of the two.

## Commands

```bash
cargo run --release -- serve --data data   # API on port 8080
cd app && bun install && bun run dev       # app on port 5180, forwards /api to 8080
```

Before a commit:

```bash
cargo fmt && cargo clippy --all-targets && cargo test
cd app && bun run check
```

Script names in `package.json` follow [.claude/rules/package-json-scripts.md](../.claude/rules/package-json-scripts.md).

## Tests

- `crates/core/tests/queries.rs` builds an index from random objects and compares hundreds of random questions with plain counting.
- `crates/server/src/http.rs` asks the real router over HTTP and MCP.
- `testdata/filter-syntax.json` keeps the two filter parsers in step.
- `scripts/check-against-duckdb.py` compares an index of a real extract with DuckDB, which reads the PBF through its own code. It does not cover the `^` filter. Run it after changes to `build.rs`, `runs.rs` or `query.rs`:

```bash
pip install duckdb && cargo build --release
python scripts/check-against-duckdb.py berlin-latest.osm.pbf data/berlin.tagfacets 200
```

- `scripts/check-items.py` asks a running server whether every item of a list has the same count as its filter. Run it after changes to `items.rs`:

```bash
python scripts/check-items.py http://127.0.0.1:8080 berlin
```

## Texts

The app speaks English and German: `app/messages/en.json` and `de.json` have the same keys. Tag names, object types in the API and wiki statuses stay in English.

## File format

`FORMAT_VERSION` in `crates/core/src/index.rs` goes up with every change of the layout. There is no migration; indexes are rebuilt from the PBF.
