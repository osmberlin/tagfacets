# tagfacets

Exact counts for any combination of OSM tags: Rust core and server, React app, PHP reader for the public site.

- `main` is a public experiment with static data. To update or publish it, follow [docs/release.md](docs/release.md). The server version is on the branch `server`.

- Read [docs/development.md](docs/development.md) for layout, commands and tests, [docs/how-it-works.md](docs/how-it-works.md) for the index.
- Every answer must be exact. A change to building or querying needs `cargo test` and `scripts/check-against-duckdb.py` on a real extract.
- API and MCP share `crates/server/src/service.rs`. `php/src` gives the same answers: `scripts/compare-php.ts` must find no difference. Keep all, `docs/api.md` and the app's `src/api/schemas.ts` in step.
- User-facing text goes into both `app/messages/en.json` and `de.json`.
- Large builds (Germany and up) take several GB of RAM. Check free disk space and memory first and run one at a time.
- Decisions between real alternatives are recorded with the skill `decision-log` in [docs/decisions/](docs/decisions/README.md).
