# 0001: Own index instead of a database

Decided: 2026-12-24

## Question

How do we store OSM tags so that any combination of conditions can be counted exactly and quickly, for a whole country, on a small server?

## Options

### A: Own inverted index with runs

Sort the objects by their tag set, number them, and store for every tag the runs of numbers that carry it. A combination is a set operation on these lists. Germany (extract of 2026-10-25): 335 million tags on 94 million objects become 70 million runs, 237 MB of lists. The lists of all `surface` values together take 292 KB. A prototype in DuckDB confirmed the sizes and gave the same counts as the full data (`highway=track` + `surface=gravel` + `tracktype=grade2`: 174,063 objects).

### B: DuckDB on one row per tag

The full Germany store takes 1.2 GB. Every additional condition is a join over the tag table. No own file format, and SQL for everything else. It stays our independent check (`scripts/check-against-duckdb.py`).

### C: Prepared tables per theme

One Parquet file per theme (roads, buildings, …) with 60 to 120 chosen columns: 17 to 30 MB for Germany, readable in the browser without a server. Only the chosen keys can be combined, and rare values end up in "other".

### D: Taginfo

Has counts per tag and for pairs of frequent tags. Three conditions, or "lacks the key", cannot be answered from its tables.

### E: PostgreSQL with `hstore` or `jsonb` and a GIN index

Not measured. Needs a database server, and a GIN index finds objects but still has to visit each one to count and split them.

## Decision

A.

## Reason

It is the only option that answers every combination without a list of prepared keys, and it does so from one memory-mapped file. Adding a country means adding a file. The price is a format of our own, about 1,000 lines of Rust, and no free-form queries.

## Revisit if

We need questions that sets of tags cannot answer: lengths, geometry, or filters by area smaller than a dataset.

## Affects

`crates/core`
