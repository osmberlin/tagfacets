# Plan

## Done

- Index for a country from a PBF, exact answers for any combination of conditions
- HTTP API and MCP server with the same questions
- Web app in English and German
- Wiki descriptions, approval status and project counts from the Taginfo downloads

## Next

- **What is missing.** Ideas from [a talk about missing tags](inspiration.md), tried in a prototype on Germany:
  - Objects with no other tag than those in the question. The index answers it without a new format: take the lists of all other keys away from the selection. 1 to 5 ms for one kind of road, 54 ms for all ways.
  - The most frequent tags on a selection, as an alternative to the most frequent keys. 2 to 14 ms.
  - An explanation of what "missing" can mean. For implied tags, `import-wiki.ts` would also read `tags_implies` from the Taginfo wiki download. The field needs care: the English page of `highway=motorway` lists other tags than the German one.
- **Hosting.** Open. The program is one file, needs the index files on disk and no database. Prices of December 2026, without VAT unless noted:

  | Option                                 | Cost                          | Effort and speed                                                                                                                               |
  | -------------------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
  | Small server (Hetzner CAX11, 4 GB RAM) | €6.49 a month                 | Always warm. One program and one timer. System updates are ours. **Recommended.**                                                              |
  | Container on an existing server        | nothing extra                 | Same speed, but shares memory and downtime with the other service.                                                                             |
  | Cloudflare Containers                  | $5 a month, more if always on | No system updates. Sleeps when idle, then 1 to 3 s until the first answer. The index has to be part of the image, so every update is a deploy. |
  | Cloudflare Workers                     | $5 a month                    | 128 MB of memory: too little for the key list and the text search.                                                                             |
  | Static files (web space, R2)           | nothing extra                 | Needs a WebAssembly build. Splits would load about 1 MB, the key list 17 to 29 MB, the text search 271 MB. No MCP server.                      |

- **Updates.** A nightly job builds the index where the extract already is, for example as one more step of the PBF filter service, and puts it on R2. The server fetches it, checks it with `verify`, swaps the file and restarts. The build needs 6 GB of RAM and is too big for a small server. The server reads its files at start. Answers are cached for five minutes, so for that long an open page can mix two days; an `ETag` with the checksum of the index would prevent it.
- **More countries.** One file each, already possible. Missing: comparing datasets in one view, so that the same question shows where a tag is well mapped, and adding them up. Objects on a border are in both extracts and would count twice.
- **History.** One file per date, for example `germany-2026-12-01`. Missing: a view over time. For past years, Geofabrik keeps one extract per January since 2014; Berlin 2014 and 2020 worked in a test and took less than a second to build. All 13 for Germany are about 43 GB to download. The [ohsome API](https://docs.ohsome.org) could supply single series, its version 2 needs a free key.

## Not planned

- Regions smaller than a country, and lengths in kilometres: both need geometry.
- Rebuilding the other Taginfo pages.
