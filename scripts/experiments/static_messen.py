"""Misst, wie klein ein statischer Kombi-Speicher wird.

Aufruf: python static_messen.py combo.duckdb ausgabeordner [RAM] [Threads] [Spaltenzahl]

Pro Thema (alle Objekte mit einem Haupt-Key) werden Objekte mit gleichen Tags zu einer
Zeile mit Anzahl zusammengefasst. Jeder haeufige Key wird eine Spalte. Keys mit
Freitext (name, ref) werden nur als "vorhanden" gefuehrt, seltene Werte als "andere".
Die Spalte m (Meter) enthaelt Platzhalter in realistischer Groesse, damit die Dateigroesse stimmt.
"""
import os
import sys
import time

import duckdb

db, out = sys.argv[1], sys.argv[2]
mem = sys.argv[3] if len(sys.argv) > 3 else "3GB"
threads = sys.argv[4] if len(sys.argv) > 4 else "2"
cols = [int(x) for x in (sys.argv[5] if len(sys.argv) > 5 else "60").split(",")]
themes = (sys.argv[6] if len(sys.argv) > 6 else
          "highway,building,amenity,landuse,natural,barrier,shop,railway,power,leisure,waterway,emergency,man_made,tourism,cycleway").split(",")
os.makedirs(out, exist_ok=True)
con = duckdb.connect(os.path.join(out, "work.duckdb"))
con.execute(f"SET memory_limit='{mem}'; SET threads={threads}; SET preserve_insertion_order=false; "
            f"SET temp_directory='{out}/tmp'; SET max_temp_directory_size='12GB'; ATTACH '{db}' AS d (READ_ONLY); SET search_path='d.main,work.main'")
MAXV, OTHER, TEXT = 200, 4000000000, 4000000001


def one(sql):
    return con.execute(sql).fetchone()


def theme(name, m):
    t0 = time.time()
    k0 = one(f"SELECT k FROM keys WHERE key='{name}'")
    if not k0:
        return
    k0 = k0[0]
    con.execute("CREATE OR REPLACE TABLE work.obj AS SELECT o FROM d.tags WHERE k=?", [k0])
    total = one("SELECT count(*) FROM work.obj")[0]
    con.execute("CREATE OR REPLACE TABLE work.tt AS SELECT k,v,o FROM d.tags SEMI JOIN work.obj USING (o)")
    con.execute("CREATE OR REPLACE TABLE work.kv AS SELECT k,v,count(*) n FROM work.tt GROUP BY ALL")
    # Spaltenwahl: ein Key zaehlt, wenn er bei IRGENDEINEM Hauptwert (z. B. track) oft vorkommt, nicht nur insgesamt
    con.execute("SET preserve_insertion_order=false; CREATE OR REPLACE TABLE work.main AS SELECT o, v mv FROM work.tt WHERE k=?", [k0])
    con.execute(f"""CREATE OR REPLACE TABLE work.score AS SELECT k, max(c / mc) score FROM
        (SELECT k, mv, count(*) c FROM work.tt JOIN work.main USING (o) GROUP BY k, mv) JOIN
        (SELECT mv, count(*) mc FROM work.main GROUP BY mv HAVING count(*) >= greatest(200, {total} * 0.0002)) USING (mv) GROUP BY k""")
    con.execute(f"""CREATE OR REPLACE TABLE work.kk AS SELECT k, n, cov, row_number() OVER (ORDER BY n DESC, k) r FROM
        (SELECT k, sum(n) n, sum(n) FILTER (rn<={MAXV}) / sum(n) cov
         FROM (SELECT *, row_number() OVER (PARTITION BY k ORDER BY n DESC, v) rn FROM work.kv) GROUP BY k)
        JOIN (SELECT k FROM work.score ORDER BY score DESC, k LIMIT {m}) USING (k)""")
    # Wert-Zuordnung: Freitext -> TEXT, seltene Werte -> OTHER
    con.execute(f"""CREATE OR REPLACE TABLE work.map AS SELECT k, v, r,
        CASE WHEN cov<0.8 THEN {TEXT} WHEN rn>{MAXV} THEN {OTHER} ELSE v END::UINTEGER w
        FROM (SELECT *, row_number() OVER (PARTITION BY k ORDER BY n DESC, v) rn FROM work.kv) JOIN work.kk USING (k)""")
    con.execute("""CREATE OR REPLACE TABLE work.sets AS SELECT h, t, count(*) n, min(o) rep FROM
        (SELECT o, (o & 3)::UTINYINT t, bit_xor(hash((k::UBIGINT << 32) | w)) h FROM work.tt JOIN work.map USING (k, v) GROUP BY o) GROUP BY h, t""")
    rows = one("SELECT count(*), sum(n) FROM work.sets")
    assert rows[1] == total, (rows, total)
    keys = con.execute("SELECT r, key FROM work.kk JOIN d.keys USING (k) ORDER BY r").fetchall()
    con.execute(f"""CREATE OR REPLACE TABLE work.words AS SELECT DISTINCT w, coalesce(value,
        CASE w WHEN {OTHER} THEN '…andere' ELSE '…Text' END) s FROM work.map LEFT JOIN d.vals ON w=vals.v""")
    # Umbau in Portionen und mit nummerierten Werten (ENUM), sonst sprengen 120 Textspalten den Zwischenspeicher
    typ = f"e_{name.replace(':', '_')}_{m}"
    con.execute(f"CREATE TYPE work.{typ} AS ENUM (SELECT DISTINCT s FROM work.words ORDER BY s)")
    con.execute(f"CREATE OR REPLACE TABLE work.names AS SELECT w, s::{typ} s FROM work.words")
    con.execute("CREATE OR REPLACE TABLE work.cells AS SELECT rep, r, s FROM work.tt JOIN work.sets ON o=rep JOIN work.map USING (k, v) JOIN work.names USING (w)")
    sel = ", ".join(f"""any_value(s) FILTER (r={r}) AS "{k.replace('"', '')}" """ for r, k in keys)
    parts = rows[0] // 250000 + 1
    for i in range(parts):
        con.execute(("CREATE OR REPLACE TABLE work.wide AS " if i == 0 else "INSERT INTO work.wide ")
                    + f"SELECT rep, {sel} FROM work.cells WHERE hash(rep) % {parts} = {i} GROUP BY rep")
    path = f"{out}/{name}-{m}.parquet"
    lead = [f'"{k}"' for _, k in keys[:12]]
    con.execute(f"""CREATE OR REPLACE TABLE work.sorted AS SELECT t, n::UINTEGER n, (n * 20 + hash(h) % (n * 200))::UINTEGER m, wide.* EXCLUDE (rep)
        FROM work.wide JOIN work.sets USING (rep) ORDER BY {', '.join(lead)}""")
    # Zurueck zu Text: ENUM-Spalten wuerden sonst je Spalte das komplette Woerterbuch speichern
    con.execute(f"""SET preserve_insertion_order=true;
        COPY (SELECT t, n, m, COLUMNS(* EXCLUDE (t, n, m))::VARCHAR FROM work.sorted)
        TO '{path}' (FORMAT parquet, COMPRESSION zstd, ROW_GROUP_SIZE 1000000); SET preserve_insertion_order=false""")
    assert one(f"SELECT count(*) FROM '{path}'")[0] == rows[0]
    size = os.path.getsize(path)
    big = con.execute(f"""SELECT path_in_schema, sum(total_compressed_size) s FROM parquet_metadata('{path}')
        GROUP BY 1 ORDER BY 2 DESC""").fetchall()
    d = dict(big)
    text = one("SELECT count(*) FROM work.kk WHERE cov<0.8")[0]
    print(f"{name}|{m}|objekte={total}|zeilen={rows[0]}|{total / rows[0]:.1f}x|MB={size / 1e6:.2f}|n+m MB={(d.get('n', 0) + d.get('m', 0)) / 1e6:.2f}"
          f"|surface MB={d.get('surface', 0) / 1e6:.3f}|freitext={text}|{time.time() - t0:.0f}s", flush=True)
    return size


for m in cols:
    total = sum(theme(x, m) or 0 for x in themes)
    print(f"SUMME {m} Spalten: {total / 1e6:.1f} MB", flush=True)
# Taginfo-Grundfunktionen: Keys und Tags mit Zaehlern nach Typ
for name, sql in (
    ("keys", "SELECT key, count(*) n, count(*) FILTER (t=0) nn, count(*) FILTER (t=1) nw, count(*) FILTER (t=2) nr, count(DISTINCT v) vals FROM tags JOIN keys USING (k) GROUP BY key ORDER BY key"),
    ("tags", "SELECT key, value, c.n, nn, nw, nr FROM (SELECT k, v, count(*) n, count(*) FILTER (t=0) nn, count(*) FILTER (t=1) nw, count(*) FILTER (t=2) nr FROM tags GROUP BY k, v) c JOIN keys USING (k) JOIN vals USING (v) ORDER BY key, c.n DESC"),
):
    con.execute(f"COPY ({sql}) TO '{out}/{name}.parquet' (FORMAT parquet, COMPRESSION zstd, ROW_GROUP_SIZE 100000)")
    print(name, one(f"SELECT count(*) FROM '{out}/{name}.parquet'")[0], "Zeilen", round(os.path.getsize(f"{out}/{name}.parquet") / 1e6, 1), "MB", flush=True)
con.close()
os.remove(f"{out}/work.duckdb")
