// Turns the Taginfo downloads into the small `wiki.json` that the server reads.
//
//     bun app/scripts/import-wiki.ts taginfo-wiki.db taginfo-projects.db data/wiki.json
//
// Downloads: https://taginfo.openstreetmap.org/download (unpack with bunzip2).
// `crates/server/src/wiki.rs` reads the result and describes the format.
import { Database } from 'bun:sqlite'
import { rename } from 'node:fs/promises'
import { z } from 'zod'

const [wikiPath, projectsPath, outPath] = process.argv.slice(2)
if (!wikiPath || !projectsPath || !outPath) {
  throw new Error('usage: import-wiki.ts <taginfo-wiki.db> <taginfo-projects.db> <out.json>')
}

type Page = { title: string; description: string }
type Entry = { status?: string; projects: number; en?: Page; de?: Page }
type KeyEntry = Entry & { values: Record<string, Entry> }

const pageRow = z.object({
  lang: z.enum(['en', 'de']),
  key: z.string(),
  value: z.string().nullable(),
  title: z.string(),
  description: z.string().nullable(),
  approval_status: z.string().nullable(),
})
const countRow = z.object({ key: z.string(), value: z.string().nullable(), projects: z.number() })

const wiki = new Database(wikiPath, { readonly: true })
const projects = new Database(projectsPath, { readonly: true })

const pages = wiki
  .query(
    `SELECT lang, key, value, title, trim(description) AS description, approval_status
     FROM wikipages WHERE lang IN ('en', 'de') AND redirect_target IS NULL AND key IS NOT NULL
     ORDER BY key, value, lang DESC`,
  )
  .all()
  .map((row) => pageRow.parse(row))

// Without a prototype, a key like `constructor` is just a key.
const keys: Record<string, KeyEntry> = Object.create(null)
for (const { lang, key, value, title, description, approval_status } of pages) {
  const entry = (keys[key] ??= { projects: 0, values: Object.create(null) })
  const target = value === null ? entry : (entry.values[value] ??= { projects: 0 })
  // English comes first and is the page where the status is kept up to date.
  if (approval_status) target.status ??= approval_status
  target[lang] = { title, description: description ?? '' }
}

const counts = projects
  .query(
    'SELECT key, value, count(DISTINCT project_id) AS projects FROM project_tags GROUP BY key, value',
  )
  .all()
for (const row of counts) {
  const { key, value, projects: n } = countRow.parse(row)
  const target = value === null ? keys[key] : keys[key]?.values[value]
  if (target) target.projects = n
}

const { data_until } = z
  .object({ data_until: z.string() })
  .parse(wiki.query('SELECT data_until FROM source').get())
// A running server must not find a half-written file.
await Bun.write(`${outPath}.partial`, JSON.stringify({ data_until, keys }))
await rename(`${outPath}.partial`, outPath)
const values = Object.values(keys).reduce((n, entry) => n + Object.keys(entry.values).length, 0)
console.log(`${Object.keys(keys).length} keys and ${values} tags, wiki state ${data_until}`)
