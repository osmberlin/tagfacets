# Development

## Layout

| Path                | What                                                                          |
| ------------------- | ----------------------------------------------------------------------------- |
| `crates/core`       | builds and reads index files, answers questions; knows nothing about HTTP      |
| `crates/server`     | the `tagfacets` program: command line, HTTP API, MCP                           |
| `php`               | the same answers in PHP, for the public site: [release.md](release.md)          |
| `app`               | web app: React, TanStack Router and Query, Tailwind, Paraglide                 |
| `testdata`          | examples that Rust and TypeScript both test against                            |
| `scripts`           | checks on real data, and the release of the public site                        |
| `data`              | index files and `wiki.json`, not in Git                                        |

`crates/server/src/service.rs` holds every question once, with its parameters and answer. `http.rs` and `mcp.rs` only connect it to the outside. A new question goes into `core/src/query.rs`, then `service.rs`, then one line in each of the two. `php/src/Query.php` is its counterpart, and `Runs`, `PositionList`, `Text` and `Filter` follow the Rust files of the same name.

## The app

The start page and the four views (`browse`, `table`, `compare`, `history`) have one folder each in `app/src`. They share the search parameters of the root route (`analysis/analysis-search.ts`), so a question survives the change from one view to the next, and every state is a link. `layout/view-page.tsx` is the frame around the views.

The history view asks Taginfo for the development of single tags, directly from the browser and only for the tags it shows. `taginfo/chronology-query.ts` keeps one number per month in the browser's storage for a week.

## Commands

```bash
cargo run --release -- serve --data data   # API on port 8080
cd app && bun install && bun run dev       # app on port 5180, forwards /api to 8080
```

The server looks at the data folder every 30 seconds and takes over new, changed and removed files without a restart. It reads every index completely before it uses it, also at the start. A file that is damaged does not replace the one before.

`build` writes next to its target and renames at the end. Do the same when you copy an index: writing into a file that is in use can crash the server.

Before a commit:

```bash
cargo fmt && cargo clippy --all-targets && cargo test
cd app && bun run check
php php/tests/run.php
```

Script names in `package.json` follow [.claude/rules/package-json-scripts.md](../.claude/rules/package-json-scripts.md).

## Tests

- `crates/core/tests/queries.rs` builds an index from random objects and compares hundreds of random questions with plain counting.
- `crates/server/src/http.rs` asks the real router over HTTP and MCP.
- `testdata/filter-syntax.json` keeps the two filter parsers in step.
- `scripts/check-against-duckdb.py` compares an index of a real extract with DuckDB, which reads the PBF through its own code. It does not cover the `^` filter. Run it after changes to `build.rs`, `runs.rs` or `query.rs`:

```bash
cargo build --release
python3 -m venv .venv && .venv/bin/pip install duckdb
.venv/bin/python scripts/check-against-duckdb.py berlin-latest.osm.pbf data/berlin.tagfacets 200
```

- `scripts/check-items.py` asks a running server whether every item of a list has the same count as its filter. Run it after changes to `items.rs`:

```bash
python3 scripts/check-items.py http://127.0.0.1:8080 berlin
```

- `php/tests/run.php` tests the parts of the PHP program that need no data.
- `scripts/compare-php.ts` asks the Rust server and the PHP program the same random questions and stops at the first difference. Run it after changes to either of them, with both running:

```bash
cargo run --release -- serve --data data                          # first terminal
bun scripts/release.ts build && bun scripts/release.ts preview    # second terminal
bun scripts/compare-php.ts http://127.0.0.1:8080 http://127.0.0.1:8093 berlin 300
```

## Texts

The app speaks English and German: `app/messages/en.json` and `de.json` have the same keys. Tag names, object types in the API and wiki statuses stay in English.

Every percentage in the app has one full sentence that names what 100 % is: "Of all 1,000 ways with the tag highway=residential, 20% (200) have the tag surface=asphalt." `app/src/analysis/share-sentence.ts` builds these sentences. They stand above a table for the chosen cell, or in a hint (`app/src/shared/hint.tsx`) on hover, focus and tap. A new percentage needs such a sentence too. A cell of the cross table has one sentence per mode, because the same count is a different share of its row, its column and all objects.

## File format

`FORMAT_VERSION` in `crates/core/src/index.rs` goes up with every change of the layout. There is no migration; indexes are rebuilt from the PBF.
