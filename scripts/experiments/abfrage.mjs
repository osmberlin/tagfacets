// Beantwortet Kombi-Abfragen nur mit Teilabrufen einer Parquet-Datei: node abfrage.mjs datei.parquet
import { open, stat } from 'node:fs/promises'
import { parquetMetadataAsync, parquetReadObjects } from 'hyparquet'
import { compressors } from 'hyparquet-compressors'
const path = process.argv[2], fh = await open(path), size = (await stat(path)).size
let bytes = 0, calls = 0
const file = { byteLength: size, async slice(a, b = size) { if (a < 0) a += size; const buf = Buffer.alloc(b - a); await fh.read(buf, 0, b - a, a); bytes += b - a; calls++; return buf.buffer.slice(buf.byteOffset, buf.byteOffset + b - a) } }
const metadata = await parquetMetadataAsync(file)
console.log('Datei', (size / 1e6).toFixed(2), 'MB, Kopfdaten', (bytes / 1e6).toFixed(2), 'MB')
for (const [filters, group] of [[{ highway: 'track' }, 'surface'], [{ highway: 'track', surface: 'gravel' }, 'tracktype'], [{ highway: 'cycleway', surface: 'asphalt', lit: 'yes' }, 'segregated'], [{ highway: 'residential' }, 'maxspeed']]) {
  bytes = calls = 0; const t = performance.now()
  const rows = await parquetReadObjects({ file, metadata, compressors, columns: [...Object.keys(filters), group, 'n'] })
  const out = new Map(); let sum = 0
  for (const r of rows) { if (Object.entries(filters).every(([k, v]) => r[k] === v)) { out.set(r[group] ?? '(fehlt)', (out.get(r[group] ?? '(fehlt)') ?? 0) + r.n); sum += r.n } }
  console.log(JSON.stringify(filters), 'nach', group, '|', sum, '|', (bytes / 1e6).toFixed(3), 'MB,', calls, 'Abrufe,', Math.round(performance.now() - t), 'ms |', [...out].sort((a, b) => b[1] - a[1]).slice(0, 4).map(x => x.join('=')).join(' '))
}
await fh.close()
