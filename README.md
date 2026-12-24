# tagfacets

Count any combination of OpenStreetMap tags, exactly and in milliseconds.

Taginfo tells you how often a tag is used and which two tags occur together. tagfacets answers the next question: _of all tracks with `tracktype=grade2`, how many have which `surface`, and how many have none?_ With any number of conditions, for any key, without a list of prepared themes.

- **Web app** in English and German: conditions, split by a key, cross table of two keys, keys that occur together. Every view is a link.
- **HTTP API** and **MCP server** with the same questions, for scripts and AI clients: [docs/api.md](docs/api.md)
- **One program, one file per region.** No database server.

tagfacets is a separate project and does not replace Taginfo. Descriptions, approval status and project counts come from the [Taginfo downloads](https://taginfo.openstreetmap.org/download).

## Quick start

You need Rust 1.90, [Bun](https://bun.sh) 1.5 and a PBF file, for example from [Geofabrik](https://download.geofabrik.de).

```bash
cargo build --release
mkdir -p data
./target/release/tagfacets build berlin-latest.osm.pbf data/berlin.tagfacets
(cd app && bun install && bun run build)
./target/release/tagfacets serve --data data --app app/dist
```

Then open <http://127.0.0.1:8080>. Every `*.tagfacets` file in `data` is one dataset; its file name is the id.

Ask on the command line:

```bash
./target/release/tagfacets query data/berlin.tagfacets highway=track '!surface'
./target/release/tagfacets query data/berlin.tagfacets highway=cycleway --by surface --by smoothness
```

Add the wiki descriptions (optional): download `taginfo-wiki.db.bz2` and `taginfo-projects.db.bz2`, unpack them, and run

```bash
bun app/scripts/import-wiki.ts taginfo-wiki.db taginfo-projects.db data/wiki.json
```

## Learn more

- [docs/how-it-works.md](docs/how-it-works.md): the idea behind the index, file format, numbers
- [docs/api.md](docs/api.md): endpoints, filter syntax, MCP setup
- [docs/development.md](docs/development.md): layout, commands, tests
- [docs/decisions/](docs/decisions/README.md): what we weighed and why
- [docs/plan.md](docs/plan.md): what comes next

## License

Code: [AGPL-3.0](LICENSE.md). Index files contain data from OpenStreetMap contributors under the [ODbL](https://www.openstreetmap.org/copyright). Descriptions come from the OSM wiki under CC BY-SA 2.0.
