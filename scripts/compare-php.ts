#!/usr/bin/env bun
/**
 * Asks the Rust server and the PHP version the same random questions and compares the answers byte by byte
 * (after parsing). The Rust engine is checked against DuckDB, so this makes the PHP version exact too.
 *
 *     bun scripts/compare-php.ts http://127.0.0.1:8080 http://127.0.0.1:8093 berlin [rounds] [seed]
 */
import { isDeepStrictEqual } from 'node:util'

const [rust, php, dataset, rounds = '300', seed = '1'] = process.argv.slice(2)
if (!rust || !php || !dataset)
  throw new Error('usage: compare-php.ts <rust> <php> <dataset> [rounds] [seed]')

// Repeatable, so that a difference can be looked at again.
let state = Number(seed)
const random = () => {
  state = Number((BigInt(state) * 1103515245n + 12345n) % 2147483648n)
  return state / 2147483648
}
const below = (n: number) => Math.floor(random() * n)
const pick = <T>(list: readonly T[]) => list[below(list.length)] as T

type Answer = { status: number; body: any }
const ask = async (server: string, path: string): Promise<Answer> => {
  const response = await fetch(`${server}/api/${path}`)
  return { status: response.status, body: await response.json() }
}

let asked = 0
let nonEmpty = 0
let tooBroad = 0
let slowest = { ms: 0, path: '' }
const compare = async (path: string) => {
  const start = performance.now()
  const got = await ask(php, path)
  const ms = performance.now() - start
  if (ms > slowest.ms) slowest = { ms, path }
  const expected = await ask(rust, path)
  // The web space refuses what takes it more than 10 seconds.
  if (got.status === 422) {
    tooBroad++
    return expected.body
  }
  // The wording of an error may differ, its status not.
  const same =
    expected.status === got.status &&
    (expected.status !== 200 || isDeepStrictEqual(got.body, expected.body))
  if (!same) {
    console.error(
      `DIFFERENT ${path}\nrust ${JSON.stringify(expected).slice(0, 1500)}\nphp  ${JSON.stringify(got).slice(0, 1500)}`,
    )
    process.exit(1)
  }
  asked++
  if (expected.body.total > 0) nonEmpty++
  return expected.body
}
const query = (params: Record<string, string | number | string[]>) =>
  Object.entries({ dataset: dataset as string, ...params })
    .flatMap(([name, value]) => [value].flat().map((v) => `${name}=${encodeURIComponent(v)}`))
    .join('&')

const escapeKey = (key: string) => key.replace(/[\\=!~^]/g, '\\$&')
const escapeValue = (value: string) => value.replace(/[\\|]/g, '\\$&')

await compare('datasets')
const allKeys: string[] = (await compare(`keys?${query({ limit: 1000 })}`)).keys.map(
  (k: any) => k.key,
)
// Frequent keys more often, because most real questions are about them.
const someKey = () => allKeys[Math.floor(allKeys.length * random() ** 3)] as string

const someFilter = async () => {
  const key = someKey()
  const name = escapeKey(key)
  const { values } = await ask(rust, `breakdown?${query({ key, limit: 200 })}`).then((a) => a.body)
  const value = () => (pick(values) as { value: string } | undefined)?.value ?? 'x'
  const part = () => {
    const letters = [...value()]
    const from = below(letters.length)
    const text = letters.slice(from, from + 1 + below(6)).join('')
    const cased = random() < 0.3 ? text.toUpperCase() : text
    return cased.trim() === '' ? 'a' : cased.replaceAll('\\', '\\\\')
  }
  switch (below(9)) {
    case 0:
      return name
    case 1:
      return `!${name}`
    case 2:
      return `${name}!=${escapeValue(value())}|${escapeValue(value())}`
    case 3:
      return `${name}=${escapeValue(value())}|${escapeValue(value())}|gibt es nicht`
    case 4:
      return `${name}~${part()}`
    case 5:
      return `traffic_sign^${pick(['1022-10', 'de:240', '240,1022-10', '260', 'HGV', '250'])}`
    default: {
      const text = escapeValue(value())
      return `${name}=${text === '*' ? '\\*' : text}`
    }
  }
}

const texts = [
  'a',
  'E',
  'stra',
  'ß',
  'Ü',
  'gravel',
  'Hauptstraße',
  'yes',
  '240',
  '1022-10',
  'i',
  'K',
  'Σ',
  '.',
  '(',
  'zzqx',
  'DE:',
  'surface',
  ' ',
  '💧',
  'bridge',
  'no',
]
const started = performance.now()
for (let round = 0; round < Number(rounds); round++) {
  const filter: string[] = []
  for (let i = below(4); i > 0; i--) filter.push(await someFilter())
  const type = pick([
    [],
    [],
    [],
    ['way'],
    ['node'],
    ['relation'],
    ['relation', 'node'],
    ['way', 'way'],
  ])
  const about = { filter, type }
  const text = pick(['', '', pick(texts)])
  const limit = pick([20, 20, 1, 0, 7, 100, 1000])
  await compare(`count?${query(about)}`)
  await compare(`breakdown?${query({ ...about, key: someKey(), text, limit })}`)
  await compare(
    `matrix?${query({ ...about, row_key: someKey(), column_key: someKey(), rows: below(12), columns: below(12) })}`,
  )
  // These read far more, so they take turns.
  if (round % 3 === 0) await compare(`keys?${query({ ...about, text, limit })}`)
  if (round % 3 === 1) await compare(`tags?${query({ ...about, limit })}`)
  if (round % 3 === 2)
    await compare(
      `items?${query({ ...about, key: pick(['traffic_sign', 'surface', 'sport', 'cuisine', someKey()]), limit })}`,
    )
  if (round % 5 === 0) await compare(`search?${query({ text: pick(texts), limit })}`)
  if (round % 5 === 1) await compare(`docs?key=${encodeURIComponent(someKey())}`)
}
for (const path of [
  'count',
  'nope',
  'count?dataset=nope',
  `count?${query({})}&filters=highway`,
  `count?${query({ filter: '=x' })}`,
  `count?${query({ filter: '!a=b' })}`,
  `count?${query({ type: 'area' })}`,
  `keys?${query({ limit: 1001 })}`,
  `keys?${query({ limit: -1 })}`,
  `keys?${query({ limit: 'x' })}`,
  `matrix?${query({ row_key: 'a', column_key: 'b', rows: 51 })}`,
  `count?${query({ filter: Array(21).fill('a') })}`,
  `count?${query({})}&dataset=x`,
  `breakdown?${query({})}`,
  `breakdown?${query({ filter: ['hihgway', 'highway'], key: 'surfcae' })}`,
  'docs?key=nope',
  'docs?key=surface&value=mud',
  `breakdown?${query({ key: '' })}`,
  `docs?key=surface&value=`,
  `search?${query({ text: '' })}`,
  `search?${query({ text: '', limit: 1000 })}`,
  'datasets?x=1',
])
  await compare(path)

console.log(
  `${dataset}: ${asked} answers are the same, ${nonEmpty} of them about at least one object, ${tooBroad} were too broad for PHP, ` +
    `${Math.round((performance.now() - started) / 1000)} s. Slowest in PHP: ${Math.round(slowest.ms)} ms, ${slowest.path}`,
)
