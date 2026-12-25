# Inspiration: the data that isn't there

"None: a story of data that isn't there", Gala Camacho (data science) and Simona Ciocoiu (UX), Diagonal, State of the Map, 19 August 2022: [video](https://media.ccc.de/v/sotm2022-18461-none-a-story-of-data-that-isn-t-there), [programme](https://2022.stateofthemap.org/sessions/HZUFPQ/), [slides](https://2022.stateofthemap.org/attachments/HZUFPQ_State_of_the_Map_talk___Aug_2022_small_YwTPHhM.pdf).

They wanted to know how hard it is to cross a road in London, and found that the first question is another one: is the data there, and can we rely on it? The second half shows designs for a tool that answers this. It was a draft in 2022, not a finished product (28:47). Their engine is open source: [diagonal-b6](https://github.com/diagonalworks/diagonal-b6).

## Key messages

Times refer to the video.

1. **Missing tags are spread unevenly** (6:21). `highway=footway` without any other tag: 20 % in the City of London, 43 % in Southwark. An analysis can hold in one area and fail in the next.
2. **"Missing" has several meanings** (9:32). The tag cannot exist here, it does not apply, it silently means "no", or nobody has mapped it. `lit` is mostly recorded when the answer is yes.
3. **Promising tags are often hardly used** (8:13). About 500 different tags on footways in central London, and `stroller=yes` once.
4. **Follow the next most frequent tag** (16:22). A "tag tree" shows for a selection which tags come next, and how many objects have none.
5. **Ask the same question elsewhere** (18:27). A combination of tags, once found, runs on other areas for comparison.
6. **Build a tool, not one answer, and design it during the analysis** (20:05). People should explore the data and decide themselves.
7. **The meaning of a missing tag should be machine-readable** (23:46). Reading the wiki tag by tag does not scale.

## The same effect in our data

Ways without any tag besides the one in the first column:

| Ways                  | Germany (2026-10-25) | Berlin (2026-12-22) |
| --------------------- | -------------------- | ------------------- |
| `highway=footway`     | 23.4 %               | 8.5 %               |
| `highway=path`        | 18.9 %               | 3.7 %               |
| `highway=track`       | 10.6 %               | 1.9 %               |
| `highway=cycleway`    | 3.4 %                | 0.3 %               |
| `highway=residential` | 1.1 %                | < 0.1 %             |

The app shows these numbers as "no other tag". They match a count with DuckDB for Berlin.

## What it means for tagfacets

| Idea                          | Here                                                                                                                                                   |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Share of missing values       | Done: every split and cross table counts them.                                                                                                         |
| Distribution in an area       | Done per dataset.                                                                                                                                      |
| Rarely used tags              | Done: every key and value comes with its count in the selection.                                                                                       |
| No other tag                  | Done: a row of its own in lists and comparisons.                                                                                                       |
| Tag tree                      | Done, in another form: the columns for browsing are a tree, with keys or whole tags as the next step, the most frequent first.                         |
| Several meanings of "missing" | Done: an explanation next to the number, with what these objects carry instead. We do not guess which meaning applies.                                 |
| Same question elsewhere       | Done: the comparison puts datasets side by side.                                                                                                       |
| Machine-readable meaning      | Planned in part: the wiki lists implied tags for some values, for example `oneway=yes` for `highway=motorway`. For `lit` and `crossing` it lists none. |
| Districts, own areas          | Not planned: a dataset is a whole extract, usually a country.                                                                                          |
| Selection on a map            | Only as a link to Overpass: the index holds no coordinates.                                                                                            |
