# tagfacets (server version)

> [!NOTE]
> This branch is **set aside**. It holds the version for a real server, finished and tested, with HTTP API, MCP server and new data without a restart. The public site is an [experiment with fixed data](https://github.com/osmberlin/tagfacets) on the branch `main`. If that turns out useful, work continues here.

Count any combination of OpenStreetMap tags, exactly and in milliseconds.

Taginfo tells you how often a tag is used and which two tags occur together. tagfacets answers the next question: _of all tracks with `tracktype=grade2`, how many have which `surface`, and how many have none?_ With any number of conditions, for any key, without a list of prepared themes.

- **Web app** in English and German. Every view is a link.
  - _Browse_: from a key to its values to the next key, with everything that is missing
  - _Cross table_: which values of two keys occur together
  - _Compare_: groups of objects or regions side by side
  - _History_: a combination in several states of the data, single tags worldwide with numbers from Taginfo
- **HTTP API** and **MCP server** with the same questions, for scripts and AI clients: [docs/api.md](docs/api.md)
- **One program, one file per region.** No database server.

tagfacets is a separate project and does not replace Taginfo. Descriptions, approval status and project counts come from the [Taginfo downloads](https://taginfo.openstreetmap.org/download).

## Inspiration

- [Taginfo](https://taginfo.openstreetmap.org), the reference for how OSM tags are used.
- ["None: a story of data that isn't there"](https://media.ccc.de/v/sotm2022-18461-none-a-story-of-data-that-isn-t-there), a talk by Gala Camacho and Simona Ciocoiu (Diagonal) at State of the Map 2022. It shows why to look at what is missing before you analyse OSM data. Missing tags are spread unevenly, and a missing tag can mean several things. What we take from it: [docs/inspiration.md](docs/inspiration.md)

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
- [docs/inspiration.md](docs/inspiration.md): the talk behind our view on missing tags

## License

Code: [AGPL-3.0](LICENSE.md). Index files contain data from OpenStreetMap contributors under the [ODbL](https://www.openstreetmap.org/copyright). Descriptions come from the OSM wiki under CC BY-SA 2.0.
