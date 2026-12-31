# Plan

The public site is an [experiment](release.md) with fixed data. What comes next depends on the answers to it. The list below continues with the branch `server`.

## Done

- Index for a country from a PBF, exact answers for any combination of conditions
- HTTP API and MCP server with the same questions
- Web app in English and German with four views: browse key by key, cross table, comparison of groups or datasets, history
- Objects without any other tag, and the most frequent tags on a selection
- An explanation of what "missing" can mean, next to the number
- Wiki descriptions, approval status and project counts from the Taginfo downloads
- New index files without a restart, and pages that never mix two versions of the data

## Next

- **Implied tags.** The explanation of a missing key could name the tags that imply it. `import-wiki.ts` would read `tags_implies` from the Taginfo wiki download. The field needs care: the English page of `highway=motorway` lists other tags than the German one.
- **Hosting of the server version.** Open. The program is one file, needs the index files on disk and no database. Prices read on 2026-12-25, without VAT:

  | Option                                 | Cost                                                   | Effort and speed                                                                                                                                                                                                |
  | -------------------------------------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | Container on an existing server        | nothing extra                                          | Always warm. Needs about 100 MB of memory of its own, 650 MB of disk for Germany and as much free memory for the file cache. Shares downtime with the other services. **Recommended.**                          |
  | Small server (Hetzner CAX11, 4 GB RAM) | €6.49 a month                                          | Always warm, system updates are ours. Hetzner lists its cheap plans (CX, CAX) as currently unavailable. A plan with 4 GB that is not marked so costs €17 to €20.                                                |
  | Cloudflare Containers, 1 GB            | $5 a month for the account, about $7 more if always on | Not part of the free plan. Sleeps when idle, then 1 to 3 s until the first answer. A quarter of a CPU core. The disk is empty after each sleep, so the index is part of the image and every update is a deploy. |
  | Cloudflare Workers                     | $5 a month                                             | 128 MB of memory: too little for the key list and the text search.                                                                                                                                              |
  | Static files (web space, R2)           | nothing extra                                          | Needs a WebAssembly build. Splits would load about 1 MB, the key list 17 to 29 MB, the text search 271 MB. No MCP server.                                                                                       |

- **Updates.** A nightly job runs `tagfacets build` where the extract already is. The server takes over the new file by itself. Open: which machine runs the job, and a container image.
- **More countries.** One file each, and the app compares them side by side. Missing: adding them up. Objects on a border are in both extracts and would count twice.
- **Older states.** The history view shows every dataset of a region by its date, so it needs one more file per date. The nightly job can keep one file per month: about 8 GB a year for Germany. A region needs at least two. For past years, Geofabrik keeps one extract per January since 2014; Berlin 2014 and 2020 worked in a test and took less than a second to build. All 13 for Germany are about 43 GB to download. The [ohsome API](https://docs.ohsome.org) could supply single series, its version 2 needs a free key.

## Not planned

- Regions smaller than a country, and lengths in kilometres: both need geometry.
- Rebuilding the other Taginfo pages.
