import type { ObjectType } from '@/api/schemas'
import type { Filter } from './filter'

const quote = (text: string) => `"${text.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`
const literal = (text: string) => text.replaceAll(/[\\^$.|?*+()[\]{}]/g, '\\$&')
const anyOf = (values: string[]) => `^(${values.map(literal).join('|')})$`

/** The items of a list, as `split` in `crates/core/src/items.rs` finds them. */
const splitItems = (text: string) =>
  text
    .split(/[;,|]/)
    .map((part) => part.trim().replace(/^[A-Z]{2}:\s*/, ''))
    .filter((item) => item !== '')

const condition = ({ key, kind, values }: Filter) => {
  const name = quote(key)
  const first = values[0] ?? ''
  switch (kind) {
    case 'exists':
      return `[${name}]`
    case 'missing':
      return `[!${name}]`
    case 'in':
      return values.length === 1 && first !== ''
        ? `[${name}=${quote(first)}]`
        : `[${name}~${quote(anyOf(values))}]`
    case 'not-in':
      return `[${name}][${name}!~${quote(anyOf(values))}]`
    case 'contains':
      return `[${name}~${quote(literal(first))},i]`
    case 'item':
      return splitItems(first)
        .map(
          (item) => `[${name}~${quote(`(^|[;,|]) *([a-z]{2}: *)?${literal(item)} *($|[;,|])`)},i]`,
        )
        .join('')
  }
}

/** A query for the visible map area on overpass-turbo.eu, to look at examples. */
export const overpassQuery = (filters: Filter[], types: ObjectType[]) => {
  const conditions = filters.map(condition).join('')
  // Without a positive condition Overpass would walk over every object.
  const tagged = filters.some(({ kind }) => kind !== 'missing') ? '' : '[~"."~"."]'
  const kinds = types.length === 0 ? ['nwr'] : types
  const statements = kinds.map((kind) => `  ${kind}${tagged}${conditions}({{bbox}});`)
  return `[out:json][timeout:60];\n(\n${statements.join('\n')}\n);\nout geom;`
}

export const overpassUrl = (filters: Filter[], types: ObjectType[]) =>
  `https://overpass-turbo.eu/?Q=${encodeURIComponent(overpassQuery(filters, types))}`
