# API and MCP

This describes the Rust server. The public site answers the same questions under `/api` for its own app only, see [the differences](#the-public-site).

All answers are exact counts of OSM objects (nodes, ways, relations) with at least one tag. Ways and relations are not split into areas and lines.

## Filters

A filter is one condition on one key, written as text. All filters of a request must hold.

| Text                      | Objects that                                                    |
| ------------------------- | --------------------------------------------------------------- |
| `surface` or `surface=*`  | have the key                                                    |
| `!surface`                | lack the key                                                    |
| `surface=gravel\|dirt`    | have one of these values                                        |
| `surface!=gravel\|dirt`   | have the key, but none of these values                          |
| `name~brücke`             | have a value that contains the text, ignoring case              |
| `traffic_sign^1022-10`    | have a value that lists this item, ignoring case                |

`traffic_sign^1022-10` finds `DE:240,1022-10`, but not `DE:1022-101`. Items are separated by `;`, `,` or `|`, and a country prefix like `DE:` does not count. `/items` uses the same rule, so an item has the same count in both. `^240,1022-10` asks for values that list both. To find `1022-10[text]` as well, use `traffic_sign~1022-10`.

A backslash makes the next character literal: `ref=A\|B`. More examples: [testdata/filter-syntax.json](../testdata/filter-syntax.json).

`surface!=gravel` leaves out objects without `surface`. Use `!surface` to ask for those.

## HTTP

Every endpoint is a `GET` under `/api` and answers with JSON. Lists in the query string repeat the name: `filter=highway&filter=!surface`. Encode special characters inside a filter: `=` as `%3D`, `+` as `%2B`, `&` as `%26`, `#` as `%23`, `%` as `%25`.

| Endpoint     | Answer                                                          | Parameters besides `dataset`, `filter`, `type` |
| ------------ | --------------------------------------------------------------- | ----------------------------------------------- |
| `/datasets`  | the datasets with region, time of the data and object counts    | takes none at all                               |
| `/count`     | number of objects, in total and by type                         |                                                 |
| `/breakdown` | objects by value of a key, and how many lack it                 | `key`, `text`, `limit`                          |
| `/items`     | the same for the items inside the values, as in `traffic_sign`  | `key`, `limit`                                  |
| `/matrix`    | cross table of two keys                                         | `row_key`, `column_key`, `rows`, `columns`      |
| `/keys`      | keys that occur on the objects                                  | `text`, `limit`                                 |
| `/tags`      | the most frequent tags on the objects                           | `limit`                                         |
| `/search`    | tags of any key whose value contains a text                     | only `dataset`, `text`, `limit`                 |
| `/docs`      | what the OSM wiki says about a key and its values               | only `key`, `value`                             |

- `dataset` is required. `type` is `node`, `way` or `relation` and can repeat; without it, all types count.
- `text` limits the list to entries that contain it. An exact match comes first.
- `limit` is 20 by default and at most 1000. `rows` and `columns` are 10 by default and at most 50. A question can have up to 20 filters.

```bash
curl 'http://127.0.0.1:8080/api/breakdown?dataset=berlin&filter=highway%3Dtrack&key=surface&limit=2'
```

```json
{
  "total": 5350,
  "missing": 1016,
  "distinct": 24,
  "values": [
    { "value": "dirt", "count": 1039 },
    { "value": "ground", "count": 752 }
  ],
  "other": 2543
}
```

`total` = `missing` + all `values` + `other`. In `/items` an object counts once for each of its items, so those counts can add up to more than `total`. In `/matrix`, `cells[row][column]` follows the order of `rows` and `columns`, where the last two buckets are `other` and `missing`.

`/keys` also counts `no_other_key`: objects that have no key besides those the filters ask for. For `filter=highway=footway` these are the footways nobody has described any further. `/tags` leaves out the keys that the filters ask for, because their tags say nothing new.

Errors have the form `{ "error": "…" }` with status 400 (wrong parameters, unknown ones included) or 404 (no such dataset). An unknown key or value is no error: it counts 0 objects. Keys that no object in the dataset has are listed as `unknown_keys`, because they are usually spelling mistakes.

Answers have an `ETag` that changes when the data changes, for all questions at once. Send it back as `If-None-Match` to get a `304` without a body while your copy still holds.

## The public site

The PHP program of the [experiment](release.md) has the same endpoints and gives the same answers. It has no MCP server, and other websites cannot read its answers (no CORS). Please do not build on it: it can go away. A question that needs more than 10 seconds or too much memory gets a 422, for example all names that contain an "e". When too many slow questions come at once, it answers 503. `/verify` is for the release script.

## MCP

The same questions as tools: `list_datasets`, `count_objects`, `split_by_key`, `split_by_item`, `cross_table`, `keys_on_objects`, `tags_on_objects`, `search_tags`, `explain_key`.

A running server offers them at `/mcp` (Streamable HTTP):

```bash
claude mcp add --transport http tagfacets http://127.0.0.1:8080/mcp
```

Without a server, a client can start the program itself:

```bash
claude mcp add tagfacets -- /path/to/tagfacets mcp --data /path/to/data
```

The server listens on `127.0.0.1:8080`; change that with `--listen 0.0.0.0:8080`. Behind a public host name, also pass `--host example.org`. MCP requests for other host names are refused, which protects local servers from web pages that rebind DNS names.
