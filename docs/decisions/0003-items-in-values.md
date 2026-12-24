# 0003: Several items in one value

Decided: 2026-12-24

## Question

`traffic_sign=DE:240,1022-10` holds two signs in one text. Germany has 16,365 different values of `traffic_sign`; `1022-10` stands alone 1,412 times but is contained in 36,537 objects. How do we count the items?

## Options

### A: Split while building

Store an extra list per item. Fast, but the rules for splitting become part of the file, and we would have to choose the keys in advance.

### B: Split while answering

Store raw values only. Every object has exactly one value per key, so the count of an item is the sum over the values that contain it. No object counts twice.

## Decision

B. Two rules, both in `crates/core/src/items.rs`:

- To **find** an item (`traffic_sign^1022-10`), it must stand between characters that are not a letter, digit, `.` or `-`.
- To **list** the items, values are split at `;`, `,` and `|`, and a country prefix like `DE:` is removed.

## Reason

The raw values stay complete, any key can be split, and a better rule needs no new index files.

The two rules can differ: finding `1022-10` also hits `DE:1022-10[text]`, which the list shows as its own item.

## Revisit if

Users need rules per key, for example for `opening_hours` or `turn:lanes`.

## Affects

`crates/core/src/items.rs`, `/api/items`, `split_by_item`
