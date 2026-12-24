// The text form of a condition, as the API reads it. `crates/core/src/filter.rs` is the reference;
// both sides test against `testdata/filter-syntax.json`.

import { splitItems } from './items'

export const filterKinds = ['exists', 'missing', 'in', 'not-in', 'contains', 'item'] as const
export type FilterKind = (typeof filterKinds)[number]

export type Filter = {
  key: string
  kind: FilterKind
  /** Empty for `exists` and `missing`, exactly one text for `contains` and `item`. */
  values: string[]
}

/** Split off everything up to the first character in `stops`, resolving backslash escapes. */
const takeUntil = (text: string, stops: string) => {
  let out = ''
  const chars = Array.from(text)
  for (let i = 0; i < chars.length; i++) {
    const char = chars[i] ?? ''
    if (char === '\\') {
      i++
      out += chars[i] ?? '\\'
    } else if (stops.includes(char)) {
      return { taken: out, rest: chars.slice(i).join('') }
    } else {
      out += char
    }
  }
  return { taken: out, rest: '' }
}

const splitValues = (text: string) => {
  const values: string[] = []
  for (let rest = `|${text}`; rest !== '';) {
    const next = takeUntil(rest.slice(1), '|')
    values.push(next.taken)
    rest = next.rest
  }
  return values
}

/** Returns `undefined` for text that is not a filter. */
export const parseFilter = (text: string): Filter | undefined => {
  const negated = text.startsWith('!')
  const { taken: key, rest } = takeUntil(negated ? text.slice(1) : text, '=!~^')
  if (key === '') return undefined
  if (negated) return rest === '' ? { key, kind: 'missing', values: [] } : undefined
  if (rest === '' || rest === '=*') return { key, kind: 'exists', values: [] }
  if (rest.startsWith('!=')) return { key, kind: 'not-in', values: splitValues(rest.slice(2)) }
  if (rest.startsWith('=')) return { key, kind: 'in', values: splitValues(rest.slice(1)) }
  if (rest.startsWith('!')) return undefined
  const { taken } = takeUntil(rest.slice(1), '')
  if (rest.startsWith('~')) {
    return taken.trim() === '' ? undefined : { key, kind: 'contains', values: [taken] }
  }
  return splitItems(taken).length === 0 ? undefined : { key, kind: 'item', values: [taken] }
}

const escape = (text: string, special: string) =>
  Array.from(text)
    .map((char) => (char === '\\' || special.includes(char) ? `\\${char}` : char))
    .join('')

export const formatFilter = ({ key: rawKey, kind, values }: Filter) => {
  const key = escape(rawKey, '=!~^')
  const list = values.map((value) => escape(value, '|')).join('|')
  switch (kind) {
    case 'exists':
      return key
    case 'missing':
      return `!${key}`
    case 'in':
      // `key=*` means "has the key", so a literal star needs the escape.
      return list === '*' ? `${key}=\\*` : `${key}=${list}`
    case 'not-in':
      return `${key}!=${list}`
    case 'contains':
      return `${key}~${escape(values[0] ?? '', '')}`
    case 'item':
      return `${key}^${escape(values[0] ?? '', '')}`
  }
}

/** Whether everything that matches `added` also matches `filter`. Only knows the common cases. */
const implies = (added: Filter, filter: Filter) => {
  if (added.key !== filter.key) return false
  if (formatFilter(added) === formatFilter(filter)) return true
  if (filter.kind === 'exists') return added.kind !== 'missing'
  if (added.kind !== 'in') return false
  if (filter.kind === 'in') return added.values.every((value) => filter.values.includes(value))
  if (filter.kind === 'not-in') return !added.values.some((value) => filter.values.includes(value))
  return false
}

/** Add a condition to the others. Drops those that say nothing more next to the new one. */
export const narrow = (filters: Filter[], added: Filter) => [
  ...filters.filter((filter) => !implies(added, filter)),
  added,
]

/** A key has one condition that says which values count. Texts and items come on top of it. */
export const mainFilterOn = (filters: Filter[], key: string) =>
  filters.findIndex((f) => f.key === key && f.kind !== 'contains' && f.kind !== 'item')
