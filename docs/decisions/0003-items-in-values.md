# 0003: Several items in one value

Decided: 2026-12-24

## Question

`traffic_sign=DE:240,1022-10` holds two signs in one text. Germany has 16,365 different values of `traffic_sign`; `DE:1022-10` stands alone 1,412 times, but 36,380 objects list the sign. How do we count the items?

## Options

### A: Split while building

Store an extra list per item. Fast, but the rules for splitting become part of the file, and we would have to choose the keys in advance.

### B: Split while answering

Store raw values only. Every object has exactly one value per key, so the count of an item is the sum over the values that contain it. No object counts twice.

## Decision

B, with one rule for listing and finding, in `crates/core/src/items.rs`: a value is split at `;`, `,` and `|`, a country prefix like `DE:` is removed, and case does not matter.

## Reason

The raw values stay complete, any key can be split, and a better rule needs no new index files.

One rule for both means that a click on an item leads to the number next to it. An earlier version found items between any characters that are not a letter, digit, `.` or `-`. It also found `1022-10[text]`, but `sport^tennis` then hit `table_tennis` too (3,523 instead of 894 objects in Berlin). Free text search with `~` still finds all spellings.

## Revisit if

Users need rules per key, for example for `opening_hours` or `turn:lanes`, or want `274[30]` counted as `274`.

## Affects

`crates/core/src/items.rs`, `/api/items`, `split_by_item`, `app/src/filter/overpass.ts`

## History

- 2026-12-24: One rule instead of two, after both code reviews found the difference.
