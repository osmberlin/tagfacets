"""Prueft die statischen Themen-Dateien gegen den vollen Kombi-Speicher.

Aufruf: python static_pruefen.py combo.duckdb ausgabeordner Spaltenzahl [RAM] [Threads]
1. Gleiche Abfragen auf beiden Seiten, 2. Datenmenge je Abfrage, 3. Aufschlag fuer 16 Laender
(zufaellig verteilt, also schlechter als echt), 4. Anteil Objekte ohne Thema, 5. Key-Paare fuer seltene Keys.
"""
import os
import sys
import time

import duckdb

db, out, m = sys.argv[1], sys.argv[2], sys.argv[3]
con = duckdb.connect()
con.execute(f"SET memory_limit='{sys.argv[4] if len(sys.argv) > 4 else '3GB'}'; SET threads={sys.argv[5] if len(sys.argv) > 5 else 2};"
            f"SET temp_directory='{out}/tmp'; SET max_temp_directory_size='12GB'; ATTACH '{db}' AS d (READ_ONLY); USE d")
kid = lambda k: con.execute("SELECT k FROM keys WHERE key=?", [k]).fetchone()[0]
vid = lambda v: con.execute("SELECT v FROM vals WHERE value=?", [v]).fetchone()[0]
P = lambda t: f"'{out}/{t}-{m}.parquet'"


def full(filters, group):
    sql = " ".join(f"SEMI JOIN (SELECT o FROM tags WHERE k={kid(k)} AND v={vid(v)}) f{i} USING (o)" for i, (k, v) in enumerate(filters[1:]))
    k, v = filters[0]
    return dict(con.execute(f"""SELECT value, count(*) FROM (SELECT o FROM tags WHERE k={kid(k)} AND v={vid(v)}) b {sql}
        LEFT JOIN (SELECT o, value FROM tags JOIN vals USING (v) WHERE k={kid(group)}) g USING (o) GROUP BY 1""").fetchall())


def static(theme, filters, group):
    w = " AND ".join(f"\"{k}\"='{v}'" for k, v in filters)
    t = time.time()
    r = dict(con.execute(f'SELECT "{group}", sum(n)::BIGINT FROM {P(theme)} WHERE {w} GROUP BY 1').fetchall())
    return r, time.time() - t


for theme, filters, group in (
    ("highway", [("highway", "track")], "surface"),
    ("highway", [("highway", "track"), ("surface", "gravel")], "tracktype"),
    ("highway", [("highway", "residential")], "maxspeed"),
    ("highway", [("highway", "cycleway"), ("surface", "asphalt"), ("lit", "yes")], "segregated"),
    ("building", [("building", "house")], "building:levels"),
):
    try:
        a, (b, sec) = full(filters, group), static(theme, filters, group)
    except (duckdb.BinderException, TypeError) as e:
        print("UEBERSPRUNGEN", theme, filters, group, str(e)[:90].replace("\n", " "))
        continue
    other = b.pop("…andere", 0)
    bad = {k: (a.get(k), n) for k, n in b.items() if a.get(k) != n}
    same = sum(a.values()) == sum(b.values()) + other
    use = {k for k, _ in filters} | {group, "n", "m"}
    mb = sum(r[1] for r in con.execute(f"SELECT path_in_schema, sum(total_compressed_size) FROM parquet_metadata({P(theme)}) GROUP BY 1").fetchall()
             if r[0].strip('"') in use) / 1e6
    print("OK  " if same and not bad else "FALSCH", filters, "nach", group, f"Summe={sum(a.values())} andere={other} {mb:.2f} MB {sec:.2f}s", bad or "", flush=True)

t = time.time()
con.execute(f"""CREATE TEMP TABLE x AS SELECT *, row_number() OVER () rid FROM {P('highway')};
    CREATE TEMP TABLE y AS SELECT rid, (hash(i, rid) % 16)::UTINYINT land, count(*)::UINTEGER c FROM (SELECT rid, unnest(range(n)) i FROM x) GROUP BY ALL;
    COPY (SELECT land, * EXCLUDE (land, c, n, m, rid), c n, (c * 20 + hash(rid, land) % (c * 200))::UINTEGER m FROM y JOIN x USING (rid) ORDER BY land, rid)
    TO '{out}/laender.parquet' (FORMAT parquet, COMPRESSION zstd, ROW_GROUP_SIZE 1000000)""")
print(f"highway mit 16 zufaelligen Laendern: {os.path.getsize(f'{out}/laender.parquet') / 1e6:.2f} MB statt {os.path.getsize(P('highway').strip(chr(39))) / 1e6:.2f} MB, {time.time() - t:.0f}s", flush=True)

themes = [f.rsplit("-", 1)[0] for f in os.listdir(out) if f.endswith(f"-{m}.parquet")]
ids = ",".join(str(kid(x)) for x in themes)
print("Objekte mit Tags / davon in einem Thema:", con.execute(
    f"SELECT count(*), count(*) FILTER (x) FROM (SELECT o, bool_or(k IN ({ids})) x FROM tags GROUP BY o)").fetchone(), flush=True)
t = time.time()
con.execute(f"""COPY (SELECT a.k k1, b.k k2, count(*)::UINTEGER n FROM tags a JOIN tags b ON a.o=b.o AND a.k<b.k GROUP BY ALL ORDER BY 1, 2)
    TO '{out}/keypaare.parquet' (FORMAT parquet, COMPRESSION zstd)""")
print("Key-Paare:", con.execute(f"SELECT count(*) FROM '{out}/keypaare.parquet'").fetchone()[0],
      f"{os.path.getsize(f'{out}/keypaare.parquet') / 1e6:.2f} MB {time.time() - t:.0f}s", flush=True)
