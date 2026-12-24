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
    """A filter that fits the given example object, as our text form and as SQL on the map `tags`."""
    key = rng.choice(list(tags))
    value = tags[key]
    column, name = f"tags[{literal(key)}]", escape(key, "=!~^")
    kind = rng.choice(["is", "is", "is", "has", "lacks", "one of", "none of", "contains"])
    if kind == "has":
        return name, f"{column} IS NOT NULL"
    if kind == "lacks":
        other, = con.execute("SELECT key FROM keys ORDER BY n DESC LIMIT 1 OFFSET ?", [rng.randrange(60)]).fetchone()
        return "!" + escape(other, "=!~^"), f"tags[{literal(other)}] IS NULL"
    if kind == "contains":
        part = value[: rng.randint(1, 6)].strip()
        if part.isascii() and part:
            return f"{name}~{escape(part, '')}", f"contains(lower({column}), lower({literal(part)}))"
    values = [value]
    if kind in ("one of", "none of"):
        rows = con.execute(
            f"SELECT DISTINCT {column} FROM objects WHERE {column} IS NOT NULL ORDER BY 1 LIMIT 3").fetchall()
        values += [row[0] for row in rows]
    if values == ["*"]:
        return f"{name}=\\*", f"{column} = '*'"
    sql = f"{column} {'NOT ' if kind == 'none of' else ''}IN ({', '.join(map(literal, values))})"
    text = "|".join(escape(v, "|") for v in values)
    return f"{name}{'!=' if kind == 'none of' else '='}{text}", f"{column} IS NOT NULL AND {sql}"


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
        filters, conditions = zip(*(random_filter(con, rng, tags) for _ in range(rng.randint(1, 3))))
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
    print(f"{rounds} random breakdowns match, {nonzero} of them with a non-empty selection")


if __name__ == "__main__":
    main()
