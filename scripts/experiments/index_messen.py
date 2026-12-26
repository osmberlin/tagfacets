"""Misst einen allgemeinen Tag-Index ohne Themen: python index_messen.py combo.duckdb arbeitsordner [RAM] [Threads]
Objekte werden nach ihren Tags sortiert und neu nummeriert. Dadurch bilden die Objekte eines Tags lange Bloecke.
Jeder Tag speichert nur Blockanfang und Blocklaenge. Damit ist jede Kombination beliebig vieler Tags exakt berechenbar.
"""
import os, sys, time
import duckdb
db, out = sys.argv[1], sys.argv[2]
con = duckdb.connect(f"{out}/w.duckdb")
con.execute(f"SET memory_limit='{sys.argv[3] if len(sys.argv) > 3 else '3GB'}'; SET threads={sys.argv[4] if len(sys.argv) > 4 else 2}; SET preserve_insertion_order=false;"
            f"SET temp_directory='{out}/tmp'; SET max_temp_directory_size='4GB'; ATTACH '{db}' AS d (READ_ONLY)")
t0 = time.time()
step = lambda x: print(f"{x}: {time.time() - t0:.0f}s", flush=True)
con.execute("CREATE TABLE tid AS SELECT k, v, count(*) n, row_number() OVER (ORDER BY count(*) DESC, k, v)::UINTEGER id FROM d.tags GROUP BY k, v")
# In Portionen nach Objekt-ID, damit wenig Zwischenspeicher noetig ist
parts = max(1, con.execute("SELECT count(*) FROM d.tags").fetchone()[0] // 15000000)
con.execute("CREATE TABLE part (l UINTEGER[], c BIGINT)")
for i in range(parts):
    con.execute(f"INSERT INTO part SELECT l, count(*) FROM (SELECT list(id ORDER BY id) l FROM d.tags JOIN tid USING (k, v) WHERE hash(o) % {parts} = {i} GROUP BY o) GROUP BY l")
step("Tag-Listen")
con.execute("CREATE TABLE obj AS SELECT l, sum(c)::BIGINT c FROM part GROUP BY l; DROP TABLE part")
print("Objekte, verschiedene Tag-Mengen:", con.execute("SELECT sum(c), count(*) FROM obj").fetchone())
# Position = laufende Nummer in der Sortierung; gleiche Tag-Mengen liegen direkt hintereinander
con.execute("CREATE TABLE pos AS SELECT l, c, sum(c) OVER (ORDER BY l ROWS UNBOUNDED PRECEDING) - c AS a FROM obj"); step("sortiert")
con.execute("CREATE TABLE runs (id UINTEGER, a UINTEGER, len UINTEGER)")
rp = parts // 2 + 1
for i in range(rp):
    con.execute(f"""INSERT INTO runs SELECT id, min(a), sum(c) FROM
        (SELECT id, a, c, sum(neu) OVER (PARTITION BY id ORDER BY a) g FROM
          (SELECT id, a, c, (a <> coalesce(lag(a + c) OVER (PARTITION BY id ORDER BY a), -1))::INT neu FROM
            (SELECT id, a::BIGINT a, c FROM (SELECT unnest(l) id, a, c FROM pos) WHERE id % {rp} = {i})))
        GROUP BY id, g""")
step("Bloecke")
assert con.execute("SELECT count(*) FROM (SELECT id, sum(len) s FROM runs GROUP BY id) JOIN tid USING (id) WHERE s <> n").fetchone()[0] == 0
con.execute(f"""SET preserve_insertion_order=true; COPY (SELECT id, (a - coalesce(lag(a + len) OVER (PARTITION BY id ORDER BY a), 0))::UINTEGER luecke, len FROM runs ORDER BY id, a)
    TO '{out}/index.parquet' (FORMAT parquet, COMPRESSION zstd, PARQUET_VERSION v2)"""); step("geschrieben")
print("Bloecke:", con.execute("SELECT count(*) FROM runs").fetchone()[0], "| Index MB:", round(os.path.getsize(f"{out}/index.parquet") / 1e6, 1))
# Bytes je Tag mit einfacher varint-Kodierung (ohne zstd): so viel laedt eine Abfrage hoechstens
vb = lambda c: f"(CASE WHEN {c}<128 THEN 1 WHEN {c}<16384 THEN 2 WHEN {c}<2097152 THEN 3 WHEN {c}<268435456 THEN 4 ELSE 5 END)"
con.execute(f"""CREATE TABLE sz AS SELECT id, sum({vb('luecke')} + {vb('len')}) b FROM '{out}/index.parquet' GROUP BY id""")
print("varint gesamt MB:", con.execute("SELECT round(sum(b)/1e6,1) FROM sz").fetchone()[0])
for k in ("highway=track", "highway=residential", "surface=asphalt", "building=yes", "building=house", "natural=tree"):
    a, b = k.split("=")
    print(k, con.execute("SELECT tid.n, b FROM tid JOIN sz USING (id) JOIN d.keys USING (k) JOIN d.vals USING (v) WHERE key=? AND value=?", [a, b]).fetchone(), "Objekte, Bytes")
for k in ("surface", "tracktype", "traffic_sign", "maxspeed", "name", "highway"):
    print(k + "=* alle Werte:", con.execute("SELECT count(*), sum(tid.n)::BIGINT, sum(b)::BIGINT FROM tid JOIN sz USING (id) JOIN d.keys USING (k) WHERE key=?", [k]).fetchone(), "Werte, Objekte, Bytes")
# Stichprobe: Dreier-Kombination ueber Bloecke gegen den vollen Bestand
ids = [con.execute("SELECT id, k, v FROM tid JOIN d.keys USING (k) JOIN d.vals USING (v) WHERE key=? AND value=?", x).fetchone() for x in (["highway", "track"], ["surface", "gravel"], ["tracktype", "grade2"])]
full = con.execute(" INTERSECT ".join(f"SELECT o FROM d.tags WHERE k={k} AND v={v}" for _, k, v in ids)).fetchall()
r = [con.execute("SELECT a, a+len FROM runs WHERE id=? ORDER BY a", [i]).fetchall() for i, _, _ in ids]
def cut(x, y):
    i = j = 0; z = []
    while i < len(x) and j < len(y):
        lo, hi = max(x[i][0], y[j][0]), min(x[i][1], y[j][1])
        if lo < hi: z.append((lo, hi))
        if x[i][1] < y[j][1]: i += 1
        else: j += 1
    return z
t = time.time(); z = cut(cut(r[0], r[1]), r[2])
print("track+gravel+grade2: Index", sum(b - a for a, b in z), "| voll", len(full), f"| {1000 * (time.time() - t):.0f} ms")
