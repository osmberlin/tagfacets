import { type Filter, formatFilter, parseFilter } from '@/filter/filter'

/** Words that take part in a search. More of them would only make it slower. */
const WORDS = 3
/** Meanings per word that are tried in combinations. */
const TRIED = 3

export const wordsOf = (text: string) => text.trim().split(/\s+/).filter(Boolean).slice(0, WORDS)

/** A word that is a condition already, such as `highway=track` or `!surface`. Not a bare key. */
export const conditionIn = (word: string) => {
  const filter = parseFilter(word)
  return filter && filter.kind !== 'exists' ? filter : undefined
}

type Tag = { key: string; value: string }

/**
 * What a word can stand for: a key of that name, the most frequent tags with it in the value, or the
 * most frequent key that contains it.
 */
export const meaningsOf = (word: string, keys: string[], tags: Tag[]): Filter[] => {
  const exists = (key: string): Filter => ({ key, kind: 'exists', values: [] })
  const same = keys.find((key) => key === word.toLowerCase())
  const similar = same === undefined ? keys.slice(0, 1).map(exists) : [exists(same)]
  const found = tags
    .slice(0, TRIED - similar.length)
    .map(({ key, value }): Filter => ({ key, kind: 'in', values: [value] }))
  return same === undefined ? [...found, ...similar] : [...similar, ...found]
}

/** `surface` and `surface=gravel` together are `surface=gravel`. Two values exclude each other. */
const join = (filters: Filter[], filter: Filter) => {
  const at = filters.findIndex(({ key }) => key === filter.key)
  const other = filters[at]
  if (!other) return [filters.concat(filter)]
  if (filter.kind === 'exists') return other.kind === 'missing' ? [] : [filters]
  return other.kind === 'exists' && filter.kind !== 'missing' ? [filters.with(at, filter)] : []
}

/** All ways to pick one meaning for every word. */
export const combine = (choices: Filter[][]) => {
  const all = choices.reduce<Filter[][]>(
    (before, next) =>
      before.flatMap((filters) => next.slice(0, TRIED).flatMap((filter) => join(filters, filter))),
    [[]],
  )
  return [...new Map(all.map((group) => [group.map(formatFilter).join('\n'), group])).values()]
}
