#!/bin/zsh
# Misst den statischen Kombi-Speicher fuer ganz Deutschland. Ein Schritt nach dem anderen, 4 Threads, 6-8 GB RAM.
# Aufruf: PYTHON=<python mit duckdb> ./nachtlauf.sh germany-latest.osm.pbf arbeitsordner
W="${0:A:h}"; PBF="${1:?PBF fehlt}"; PBF="${PBF:A}"; S="${2:?Arbeitsordner fehlt}"; mkdir -p "$S/de"; cd "$S" || exit 1
PY="${PYTHON:-python3}"
[ $(df -g . | awk 'END{print $4}') -ge 25 ] || { echo "ABBRUCH: weniger als 25 GB frei"; exit 1; }
[ -f de.duckdb ] || nice -n 10 "$PY" "$W"/combo_import.py "$PBF" de.duckdb 8GB 4 || exit 1
for m in 60 120; do nice -n 10 "$PY" "$W"/static_messen.py de.duckdb de 7GB 4 $m || exit 1; done
for m in 60 120; do echo "== Pruefung $m"; nice -n 10 "$PY" "$W"/static_pruefen.py de.duckdb de $m 7GB 4 || exit 1; done
ls -l de; df -h . | tail -1; echo FERTIG
