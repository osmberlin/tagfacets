#!/usr/bin/env python3
"""Compare index answers with DuckDB on real data.

DuckDB reads the same PBF through a separate path (its `spatial` extension), so a bug in our reader or
index shows up as a difference. Needs Python with `duckdb`.

    python scripts/check-against-duckdb.py data/berlin.osm.pbf data/berlin.tagfacets [rounds] [seed]
"""

import json
import random
import subprocess
import sys

import duckdb

BINARY = "target/release/tagfacets"
KINDS = ["node", "way", "relation"]


def ask(index, *args):
    result = subprocess.run([BINARY, "query", index, *args], capture_output=True, text=True, check=True)
    return json.loads(result.stdout)


def escape(text, special):
    return "".join("\\" + c if c in special + "\\" else c for c in text)


def literal(text):
    return "'" + text.replace("'", "''") + "'"


def random_filter(con, rng, tags):
    """A filter that fits the given example object, as our text form and as SQL on the map `tags`.

    The third part is the key if the filter asks for it, otherwise `None`.
    """
    key = rng.choice(list(tags))
    value = tags[key]
    column, name = f"tags[{literal(key)}]", escape(key, "=!~^")
    kind = rng.choice(["is", "is", "is", "has", "lacks", "one of", "none of", "contains"])
    if kind == "has":
        return name, f"{column} IS NOT NULL", key
    if kind == "lacks":
        other, = con.execute("SELECT key FROM keys ORDER BY n DESC LIMIT 1 OFFSET ?", [rng.randrange(60)]).fetchone()
        return "!" + escape(other, "=!~^"), f"tags[{literal(other)}] IS NULL", None
    if kind == "contains":
        part = value[: rng.randint(1, 6)].strip()
        if part.isascii() and part:
            return f"{name}~{escape(part, '')}", f"contains(lower({column}), lower({literal(part)}))", key
    values = [value]
    if kind in ("one of", "none of"):
        rows = con.execute(
            f"SELECT DISTINCT {column} FROM objects WHERE {column} IS NOT NULL ORDER BY 1 LIMIT 3").fetchall()
        values += [row[0] for row in rows]
    if values == ["*"]:
        return f"{name}=\\*", f"{column} = '*'", key
    sql = f"{column} {'NOT ' if kind == 'none of' else ''}IN ({', '.join(map(literal, values))})"
    text = "|".join(escape(v, "|") for v in values)
    return f"{name}{'!=' if kind == 'none of' else '='}{text}", f"{column} IS NOT NULL AND {sql}", key


def main():
    pbf, index = sys.argv[1:3]
    rounds = int(sys.argv[3]) if len(sys.argv) > 3 else 100
    rng = random.Random(int(sys.argv[4]) if len(sys.argv) > 4 else 1)
    con = duckdb.connect()
    con.execute("INSTALL spatial; LOAD spatial; SET threads = 6; SET memory_limit = '6GB'")
    con.execute("CREATE TABLE objects AS SELECT kind::VARCHAR AS kind, tags FROM ST_ReadOSM(?) WHERE cardinality(tags) > 0", [pbf])
    con.execute("CREATE TABLE keys AS SELECT key, count(*) AS n FROM (SELECT unnest(map_keys(tags)) AS key FROM objects) GROUP BY 1")

    whole = ask(index)
    expected = dict(con.execute("SELECT kind, count(*) FROM objects GROUP BY 1").fetchall())
    assert whole["by_type"] == {kind: expected.get(kind, 0) for kind in KINDS}, (whole, expected)
    keys = {k["key"]: k["count"] for k in ask(index, "--keys", "--limit", "1000000")["keys"]}
    assert keys == dict(con.execute("SELECT key, n FROM keys").fetchall()), "keys differ"
    print(f"objects by type and all {len(keys)} keys match")

    examples = con.execute(f"SELECT tags FROM objects USING SAMPLE reservoir({rounds} ROWS) REPEATABLE (7)").fetchall()
    nonzero = 0
    for number, (tags,) in enumerate(examples):
        filters, conditions, asked = zip(*(random_filter(con, rng, tags) for _ in range(rng.randint(1, 3))))
        types = rng.sample(KINDS, rng.choice([0, 0, 1, 2]))
        where = " AND ".join(f"({c})" for c in conditions)
        if types:
            where += f" AND kind IN ({', '.join(map(literal, types))})"
        args = [a for t in types for a in ("--type", t)] + ["--", *filters]
        by = rng.choice(list(tags))
        answer = ask(index, "--by", by, "--limit", "1000000", *args)
        rows = con.execute(f"SELECT tags[{literal(by)}], count(*) FROM objects WHERE {where} GROUP BY 1").fetchall()
        got = {v["value"]: v["count"] for v in answer["values"]}
        if answer["missing"]:
            got[None] = answer["missing"]
        assert got == dict(rows), f"round {number}: {args} by {by}\nindex  {got}\nduckdb {dict(rows)}"
        nonzero += answer["total"] > 0

        # What the objects have besides the keys that the filters ask for.
        asked = ", ".join(literal(key) for key in asked if key) or "''"
        bare, = con.execute(
            f"SELECT count(*) FROM objects WHERE {where} AND len(list_filter(map_keys(tags), lambda k: k NOT IN ({asked}))) = 0"
        ).fetchone()
        assert ask(index, "--keys", "--limit", "1", *args)["no_other_key"] == bare, f"round {number}: {args} bare {bare}"
        tags = {(t["key"], t["value"]): t["count"] for t in ask(index, "--tags", "--limit", "50", *args)["tags"]}
        rows = con.execute(
            f"SELECT e.key, e.value, count(*) FROM (SELECT unnest(map_entries(tags)) AS e FROM objects WHERE {where}) "
            f"WHERE e.key NOT IN ({asked}) GROUP BY 1, 2 ORDER BY 3 DESC").fetchall()
        counts = {(key, value): n for key, value, n in rows}
        assert list(tags.values()) == [n for *_, n in rows[:50]], f"round {number}: {args} tags"
        assert all(counts[tag] == n for tag, n in tags.items()), f"round {number}: {args} tags"
    print(f"{rounds} random breakdowns, tag lists and counts of objects without other keys match, {nonzero} of them with a non-empty selection")


if __name__ == "__main__":
    main()
