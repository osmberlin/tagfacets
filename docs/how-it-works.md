# How it works

## The idea

1. Read all objects that have tags. Coordinates and members are ignored.
2. Sort the objects by type and by their tags. Objects with the same tags become neighbours. Give each object its position as a number.
3. For every tag, store which positions carry it. Because neighbours are alike, this is a short list of runs, not a long list of numbers:

```
position              0  1  2  3  4  5  6  7
highway=track         ■  ■  ■  ■  ■              0–4
surface=gravel        ■  ■           ■  ■        0–1, 5–6
tracktype=grade2      ■     ■                    0, 2
```

4. A combination of conditions is the overlap of these lists. `highway=track` + `surface=gravel` is 0–1: two objects.

"Lacks the key" subtracts a list, "one of these values" joins lists. Splitting by a key counts the overlap with every value of that key. All of this works on complete lists, so the counts are exact and no combination has to be prepared.

Why this and not a database: [decision 0001](decisions/0001-own-index.md). Why the objects are sorted the way they are: [decision 0002](decisions/0002-object-order.md).

## The file

One file per dataset, a region at one point in time. It is mapped into memory: opening takes no time, and the operating system keeps in RAM only the parts that questions touch.

| Part        | Content                                                       |
| ----------- | ------------------------------------------------------------- |
| header      | magic bytes, format version, checksum, where each part starts |
| description | region, time of the data, number of objects                   |
| keys        | names, counts, order by name, runs of positions, first value  |
| values      | names, counts, order by name within a key, runs of positions  |

Runs are stored as pairs of gap and length with 1 to 5 bytes per number. Lists longer than 256 bytes start with marks: for every 64 runs the end position, the number of objects so far and where the next run is stored. A question jumps to the parts it needs and counts whole blocks without reading them ([decision 0004](decisions/0004-marks-in-long-lists.md)).

Same input, same file: the result does not depend on the number of threads or the order of objects in the PBF.

The server reads a file once completely and compares the checksum before it uses it. `tagfacets verify <file>` does the same, for example after a copy.

Limits of one file: 4 billion tagged objects, 4 billion tags per object type, 4 GB each for value names and position lists. Germany uses less than a tenth of each. The whole planet would need wider numbers.

What the file does not hold: object ids, coordinates, users, history.

## Numbers

Measured on a MacBook with 10 cores and 24 GB of RAM:

| Extract              | PBF    | Tagged objects | Tags          | Build                     | Index file |
| -------------------- | ------ | -------------- | ------------- | ------------------------- | ---------- |
| Berlin (2026-12-22)  | 0.1 GB | 2.6 million    | 11.9 million  | 0.5 s                     | 28 MB      |
| Germany (2026-10-25) | 4.9 GB | 94.1 million   | 335.2 million | 18 s, 5 threads, 3 GB RAM | 645 MB     |

Answers for Germany over HTTP, median of 15:

| Question                                  | Time   |
| ----------------------------------------- | ------ |
| Count `highway=track`                     | 0.1 ms |
| `highway=track` by `surface`              | 0.2 ms |
| `highway=track`: `surface` × `smoothness` | 1.6 ms |
| All keys on `highway=track`               | 1.1 ms |
| All 39 million buildings by `addr:street` | 19 ms  |
| Names that contain `straße`, by `surface` | 43 ms  |
| Search a text in all 10 million tags      | 12 ms  |

The build needs 3 GB of its own memory. It also maps the PBF, which the system can drop and which other tools show as up to 5 GB more. After these questions the server held 100 MB of its own memory. The rest it uses are pages of the index files, which the system can drop too. With two threads it answered 90 mixed questions a second.

Parts of the Germany file that one question reads, which matters for a cold start or a file on another machine:

| Question                           | Read          |
| ---------------------------------- | ------------- |
| Count, split by a key, cross table | 0.3 to 1.6 MB |
| All keys on a selection            | 17 to 29 MB   |
| All buildings by `addr:street`     | 49 MB         |
| Search a text in all tags          | 271 MB        |
