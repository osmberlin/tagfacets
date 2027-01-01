# The experiment on the web space

The public site is an experiment. It shows fixed data and does not update by itself. This page says how it works and how to publish a new version, also when you have not touched it for months.

There is no server program. The site is an app of static files, one index file per region, and a small PHP program that reads the index. [Decision 0005](decisions/0005-static-experiment.md) says why. The version with its own server, live updates and MCP is on the branch `server`.

## How a question is answered

```mermaid
flowchart LR
  B[Browser] -->|page, script, fonts| A[Apache on the web space]
  B -->|"/api/breakdown?…"| P[PHP]
  P --> E{browser has<br>this version?}
  E -->|yes| N[304, no work]
  E -->|no| C{in the cache?}
  C -->|yes| R[JSON]
  C -->|no| W{one of 3 places free?}
  W -->|yes| I[(index file<br>on the disk)] --> R
  I -->|more than 10 s or<br>2 million parts| Z[422, too broad]
  W -->|not within 10 s| T[503, try again]
  B -->|history of single tags| G[Taginfo]
```

- PHP reads only the parts of the index that a question needs. It writes nothing except the cache.
- The web space also hosts other sites. So only three questions compute at once and ten more may wait. A refusal is remembered for an hour.

## What lies where

```mermaid
flowchart TD
  F[folder of the subdomain] --> P["public/ — the only part visitors reach<br>app, .htaccess, api/index.php"]
  F --> S["src/18c1a45b/ — the PHP program"]
  F --> D["data/"]
  F --> C["cache/ — answers that took long, can be deleted any time"]
  D --> O["2026-12-31-a8abb57b/<br>germany.tagfacets, berlin.tagfacets, wiki.json"]
  D --> V["live — one line: data folder and program that visitors get<br>next — the pair to check before it goes live<br>previous — the pair before"]
```

Data and program always get new folders, named after their content. Only the small file `live` changes, so visitors never see half a release. The server adds an empty file `verified` to a data folder whose checksum was right.

## Publish a new version

You can ask Claude: "Update the data of the experiment and publish it, follow docs/release.md." Claude never needs to see the password, the script reads it. Or do it yourself. You need a Mac with Rust, [Bun](https://bun.sh) 1.5 and PHP 8.5 (`brew install php`).

```mermaid
flowchart TD
  A["1 New data (optional)<br>PBF → index, DuckDB check"] --> B["2 commit"]
  B --> C["3 build<br>everything into release/site"]
  C --> D["4 preview + check<br>on this computer"]
  D --> E["5 upload: new folders<br>visitors still see the old release"]
  E --> F{server: can it read the data,<br>is the checksum right?}
  F -->|no| X[stop, old data stays live]
  F -->|yes| G["switch data/live, then index.html"]
  G --> H{checks from outside}
  H -->|fail| K["you decide: run back"]
  H -->|good| J["remove old data folders<br>except the one before"]
```

**1. New data.** Skip this for a change of the app. For Germany, keep 8 GB of disk free and expect several minutes. Take all regions from the same day.

```bash
curl -L -o data/germany.osm.pbf https://download.geofabrik.de/europe/germany-latest.osm.pbf
curl -L -o data/berlin.osm.pbf https://download.geofabrik.de/europe/germany/berlin-latest.osm.pbf
cargo build --release
./target/release/tagfacets build data/germany.osm.pbf data/germany.tagfacets
./target/release/tagfacets build data/berlin.osm.pbf data/berlin.tagfacets
```

Then compare the new files with DuckDB:

```bash
python3 -m venv .venv && .venv/bin/pip install duckdb
.venv/bin/python scripts/check-against-duckdb.py data/berlin.osm.pbf data/berlin.tagfacets 200
.venv/bin/python scripts/check-against-duckdb.py data/germany.osm.pbf data/germany.tagfacets 50
```

The wiki texts have their own command in the [README](../README.md#quick-start). `datasets` in `scripts/release.config.json` lists what gets published.

**2. Commit.** Change the date at the top of the README, commit and push. The upload only accepts a build of a clean commit, so the repository always shows what is online.

**3. Build.**

```bash
bun scripts/release.ts build
```

**4. Look at it and check it.** The preview keeps running, so use a second terminal for the check.

```bash
bun scripts/release.ts preview
```

```bash
bun scripts/release.ts check http://127.0.0.1:8093
```

After a change of the PHP program or the Rust queries, also compare the two, see [development.md](development.md#tests).

**5. Upload.** About 680 MB for new data, less than 2 MB without. An upload that breaks off goes on where it stopped: start the command again.

```bash
bun scripts/release.ts upload
```

Unchanged data keeps its folder name because of the empty files `release/data-…`. Without the folder `release`, the script uploads the data again under a new name, which does no harm.

## Go back

The release before stays on the server. This switches to its data and its PHP program, and a second time forward again:

```bash
bun scripts/release.ts back
```

Run `back` before you upload the fix for a broken release. Otherwise the broken one counts as the release before.

The app in the browser stays the new one. To go back to an earlier app, check out its commit, then `build` and `upload`.

## Set up the web space once

In the KAS (administration of ALL-INKL.COM):

1. **Subdomain**: create it with the folder `/<subdomain>/public/`, PHP 8.5.
2. **DNS**: if the main domain points elsewhere (ours: GitHub Pages), the KAS sets no entry. Tools → DNS settings → new entry, type A, with the address of the web space from the start page.
3. **Certificate**: subdomain → SSL protection → Let's Encrypt.
4. **Writing**: PHP must be able to write to the folder `cache` that FTP created. If not, the PHP error log says so.
5. **FTP user** only for this site, with the folder `/<subdomain>/`. So a lost password cannot touch other sites. It needs the rights to read, write and list.
6. Put `address` into `scripts/release.config.json`. This file is public.

### The login

Server, user and password lie in the keychain of the Mac and nowhere else: the server name of ALL-INKL.COM contains the account. This asks for the password without showing it:

```bash
security add-generic-password -U -s tagfacets-ftp -a <ftpUser> -j <account>.kasserver.com -w
```

The script reads them from there and hands them to `curl` through a pipe, always over an encrypted connection.

## When something is wrong

| What you see                      | What to do                                                                                                    |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| "the data did not arrive well"    | The old data is still live. Delete the named file on the server, run `upload` again. |
| The page loads, but no numbers    | Open `/api/datasets`. "There is no release here": `data/live` is missing. 500: see the PHP error log in the KAS. |
| Checks fail after the switch      | `back`, then look for the reason with `preview`.                                                              |
| Many answers with 503             | More slow questions at once than the places in `php/src/Cache.php` allow. See the access log. |
| The disk is full                  | `cache/` is limited to 128 MB. Data folders are 680 MB each, two stay. Old files in `src/` and `public/assets/` stay too, they are small and open tabs may need them. |

## Rehearse

`RELEASE_CONFIG=/path/to/other.json` makes the script use another address and FTP server, for example one on this computer. This is how the upload, a broken upload, damaged data, `back` and the cleanup were tested.

## End the experiment

Delete the subdomain, its folder and the FTP user in the KAS, remove the password with `security delete-generic-password -s tagfacets-ftp`, and say in the README how it went.
