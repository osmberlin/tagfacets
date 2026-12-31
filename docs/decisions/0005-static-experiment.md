# 0005: A static experiment before a server

Decided: 2026-12-31

## Question

How do we find out whether exact numbers for tag combinations are useful to others, before we run and pay for a server?

## Options

Times for Germany on a laptop, one question at a time:

| Option                                   | Result                                                                                                                                                    |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A: Rust server on a machine of its own   | Median of 1 ms. Needs a server, updates and someone who watches it. Ready on the branch `server`.                                                         |
| B: PHP reads the same index on web space | Count 4 ms, split 5 ms, cross table 50 to 70 ms, keys 0.3 to 2 s, text search 0.2 to 1.5 s, worst cases up to 10 s, then a refusal. At most 256 MB of memory. No extra cost. |
| C: The browser reads the index itself    | The key list needs 17 to 29 MB, the text search 271 MB. A WebAssembly build on top.                                                                       |
| D: DuckDB or the Rust program inside PHP | Needs FFI or `exec`, which shared web space usually blocks.                                                                                               |
| E: Prepared answers as JSON              | Only the combinations somebody thought of. That is what Taginfo already does.                                                                             |

## Decision

B, with fixed data. A stays on its own branch until the experiment has an answer.

## Reason

B keeps the point of the project, any combination and exact numbers, and costs nothing. The common questions stay fast. The PHP program is a second implementation of the queries, but `scripts/compare-php.ts` asks both the same random questions and accepts no difference.

A few very broad questions are refused instead of answered, for example all objects whose name contains an "e".

Without: MCP, updates by themselves, and requests from other websites. An experiment should not collect programs that depend on it.

## Revisit if

- People use it and ask for current data, more countries or the API. Then continue with the branch `server`.
- Nobody uses it. Then switch it off, see [release.md](../release.md#end-the-experiment).

## Affects

`php/`, `scripts/release.ts`, `scripts/compare-php.ts`, `app/src/layout/experiment.tsx`
