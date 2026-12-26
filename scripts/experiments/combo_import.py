"""Baut den Kombi-Speicher (DuckDB) aus einer OSM-PBF.

Aufruf: python combo_import.py germany-latest.osm.pbf combo.duckdb [RAM, z. B. 8GB] [Threads]

Getestet mit DuckDB 1.5.5 und der Erweiterung `spatial` (ST_ReadOSM).
Tabellen: keys(k, key, n), vals(v, value, n), tags(k, v, t, o), sortiert nach k, v, o.
t = 0 Node, 1 Way, 2 Relation; o = OSM-ID * 4 + t.
"""
import os
import sys
import time

import duckdb

pbf, out = sys.argv[1], sys.argv[2]
mem = sys.argv[3] if len(sys.argv) > 3 else "8GB"
threads = int(sys.argv[4]) if len(sys.argv) > 4 else 6
enc = out + ".enc"
if os.path.exists(out):
    sys.exit(f"{out} existiert schon")

con = duckdb.connect(out)
# Ohne die abgeschalteten Optimierer landet die grosse Seite des Joins in der
# Hashtabelle; Deutschland braucht dann mehr als 8 GB Temp-Platz.
con.execute(f"""
    SET memory_limit='{mem}'; SET threads={threads}; SET preserve_insertion_order=false;
    SET disabled_optimizers='join_order,build_side_probe_side';
    LOAD spatial; ATTACH '{enc}' AS e;
""")
TYPE = "CASE kind WHEN 'node' THEN 0 WHEN 'way' THEN 1 ELSE 2 END"
SRC = f"""(SELECT t, o, x.key AS ks, x.value AS vs FROM (
    SELECT {TYPE}::UTINYINT AS t, id::BIGINT * 4 + {TYPE} AS o, unnest(map_entries(tags)) AS x
    FROM ST_ReadOSM('{pbf}') WHERE tags IS NOT NULL AND cardinality(tags) > 0))"""
start = time.time()


def step(name, sql):
    t = time.time()
    con.execute(sql)
    print(f"{name}: {time.time() - t:.1f} s", flush=True)


for table, num, col, src in (("keys", "k", "key", "ks"), ("vals", "v", "value", "vs")):
    step(table, f"""CREATE TABLE {table} AS
        SELECT row_number() OVER (ORDER BY n DESC, {col})::UINTEGER AS {num}, {col}, n
        FROM (SELECT {src} AS {col}, count(*) AS n FROM {SRC} GROUP BY 1)""")
step("kodieren", f"CREATE TABLE e.enc AS SELECT k, v, t, o FROM {SRC} JOIN keys ON ks = key JOIN vals ON vs = value")

# Portionsweise nach Key sortieren, damit die Sortierung in den RAM passt.
con.execute("CREATE TABLE tags (k UINTEGER, v UINTEGER, t UTINYINT, o BIGINT)")
bounds = [r[0] for r in con.execute(
    "SELECT max(k) FROM (SELECT k, sum(n) OVER (ORDER BY k) // 40000000 AS g FROM keys) GROUP BY g ORDER BY 1").fetchall()]
t, low = time.time(), 0
for high in bounds:
    con.execute(f"INSERT INTO tags SELECT k, v, t, o FROM e.enc WHERE k > {low} AND k <= {high} ORDER BY k, v, o")
    low = high
print(f"sortieren: {time.time() - t:.1f} s")
con.execute("DETACH e; CHECKPOINT")
os.remove(enc)
rows = con.execute("SELECT (SELECT count(*) FROM tags), (SELECT sum(n) FROM keys), (SELECT count(*) FROM keys)").fetchone()
assert rows[0] == rows[1], rows
print(f"fertig: {time.time() - start:.0f} s, {os.path.getsize(out) >> 20} MB, {rows[0]} Tags, {rows[2]} Keys")
