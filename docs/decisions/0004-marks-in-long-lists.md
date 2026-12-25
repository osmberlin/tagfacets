# 0004: Marks in long lists

Decided: 2026-12-25

## Question

Most questions compare a small selection with long lists. How do we avoid reading the lists from the start?

## Options

Median time over HTTP for Germany:

| Option                                           | All keys on `highway=track` | All keys on all objects | File   |
| ------------------------------------------------ | --------------------------- | ----------------------- | ------ |
| A: read every list completely                    | 39 ms                       | 43 ms                   | 635 MB |
| B: a mark for every 64 runs in lists > 256 bytes | 1.1 ms                      | 1.0 ms                  | 645 MB |

C: prepare the key counts for every tag. Not measured. Fast for one condition, no help for two.

## Decision

B.

## Reason

It helps every combination and costs 2 % of space. Because `highway=track` is only four runs, a question needs a few jumps per list. A mark also holds the number of objects so far, so whole blocks are counted without reading them.

The times include other changes made together with the marks: work is spread more evenly over the cores, and a selection that holds all objects with a key needs no comparison.

## Revisit if

The index should be read over the network. Then the key list, which touches every list, needs its own prepared part.

## Affects

`crates/core/src/runs.rs`, format version 3
