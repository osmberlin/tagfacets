# 0002: Order of objects in the index

Decided: 2026-12-24

## Question

The index stores runs of neighbouring objects with the same tag. Which order of the objects gives the fewest runs?

All options sort the objects by type (node, way, relation) and then by their tag list. They differ in the order of the tags within that list, which decides what is sorted first.

## Options

Runs for Berlin, extract of 2026-12-22, 11.9 million tags:

| Order of the tags                                             | Runs of values | Runs of keys |
| ------------------------------------------------------------- | -------------: | -----------: |
| A: most frequent tag first                                    |      2,230,907 |      850,830 |
| B: most frequent key first, then most frequent value          |      2,418,995 |    1,205,029 |
| C: key with the most objects per distinct value first         |  **2,163,167** |  **722,966** |
| D: like C, but divided by the square root of the value count  |      2,193,844 |      802,160 |

Sorting by type first costs almost nothing: option A without it has 2,224,404 runs of values.

## Decision

C, with the most frequent value first within each key.

## Reason

It has the fewest runs. Keys whose values repeat (`highway`, `building`) group the objects; keys with mostly unique values (`name`, `addr:housenumber`) come last, where they split nothing else. C also keeps all values of a key next to each other, so one number serves for sorting and for storage.

Type first means that "only ways" is a single run.

## Revisit if

Index size becomes a problem. Better orders exist in theory, but finding the best one is a hard optimization problem.

## Affects

`Numbering` in `crates/core/src/build.rs`
