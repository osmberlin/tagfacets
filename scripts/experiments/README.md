# Experiments

Measurements from before the Rust index, kept to show how the numbers came about. The app does not use them.
They need Python with DuckDB (`abfrage.mjs`: Node with `hyparquet` and `hyparquet-compressors`).

- `combo_import.py`: builds a DuckDB store of all tags from a PBF. The other scripts read it.
- `static_messen.py`, `static_pruefen.py`: size and correctness of precomputed files per topic.
- `index_messen.py`: size of a general tag index, the idea behind today's index.
- `abfrage.mjs`: answers questions with partial reads of a Parquet file.
- `nachtlauf.sh`: runs the measurement of the static files for Germany.
