# Plan

## Done

- Index for a country from a PBF, exact answers for any combination of conditions
- HTTP API and MCP server with the same questions
- Web app in English and German
- Wiki descriptions, approval status and project counts from the Taginfo downloads

## Next

- **Hosting.** Open: next to an existing service, or on a server of its own. The program needs the index files on disk and no database.
- **Updates.** A nightly job that fetches the extract, builds the index next to the old one and restarts the server. The server reads its files at start. Answers are cached for five minutes, so for that long an open page can mix two days; an `ETag` with the checksum of the index would prevent it.
- **More countries.** One file each, already possible. Missing: comparing countries in one view, and adding them up. Objects on a border are in both extracts and would count twice.
- **History.** One file per date, for example `germany-2026-12-01`. Missing: a view over time. For past years, the [ohsome API](https://docs.ohsome.org) could supply single series.

## Not planned

- Regions smaller than a country, and lengths in kilometres: both need geometry.
- Rebuilding the other Taginfo pages.
