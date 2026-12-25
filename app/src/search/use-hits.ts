import { keepPreviousData, useQueries } from '@tanstack/react-query'
import { fresh } from '@/api/fresh'
import { countQuery, keysQuery, searchQuery, type Selection } from '@/api/queries'
import type { Filter } from '@/filter/filter'
import * as m from '@/paraglide/messages'
import { combine, conditionIn, meaningsOf, wordsOf } from './candidates'

/** Something to open: a combination of conditions, or a key to look at. */
export type Hit = { id: string; count: number } & ({ filters: Filter[] } | { key: string })
type Group = { title: string; hits: Hit[] }

const tagHit = ({ key, value, count }: { key: string; value: string; count: number }): Hit => ({
  id: `${key}=${value}`,
  filters: [{ key, kind: 'in', values: [value] }],
  count,
})

/** What a text can mean: keys, tags, and tags for every word that occur together. */
export const useHits = (all: Selection, text: string) => {
  const words = wordsOf(text)
  const searches = useQueries({
    queries: words.map((word) => ({
      ...searchQuery(all.dataset, { text: word, limit: words.length > 1 ? 5 : 10 }),
      enabled: !conditionIn(word),
    })),
  })
  const keys = useQueries({
    queries: words.map((word) => ({
      ...keysQuery(all, { text: word, limit: 5 }),
      enabled: !conditionIn(word),
    })),
  })
  const lastWord = words.at(-1) ?? ''

  const choices = words.map((word, at) => {
    const own = conditionIn(word)
    if (own) return [own]
    const found = (keys[at]?.data?.keys ?? []).map(({ key }) => key)
    return meaningsOf(word, found, searches[at]?.data?.tags ?? [])
  })
  const candidates =
    words.length > 1 || words.some(conditionIn) ? combine(choices).filter((f) => f.length > 0) : []
  const counts = useQueries({
    queries: candidates.map((filters) => ({
      ...countQuery({ ...all, filters }),
      placeholderData: keepPreviousData,
    })),
  })
  const together = candidates
    .map(
      (filters, at): Hit => ({
        id: `together ${JSON.stringify(filters)}`,
        filters,
        count: (counts[at] && fresh(counts[at])?.total) ?? 0,
      }),
    )
    .filter(({ count }) => count > 0)
    .toSorted((a, b) => b.count - a.count)
    .slice(0, 3)

  // `asphalt` is mostly a value, `surface` mostly a key: what is used more comes first.
  const single: Group[] = [
    {
      title: m.search_keys({ text: lastWord }),
      hits: conditionIn(lastWord)
        ? []
        : (keys.at(-1)?.data?.keys ?? []).map(({ key, count }) => ({
            id: `key ${key}`,
            key,
            count,
          })),
    },
    ...words.map((word, at) => ({
      title: m.search_tags({ text: word }),
      hits: conditionIn(word) ? [] : (searches[at]?.data?.tags ?? []).map(tagHit),
    })),
  ].toSorted((a, b) => (b.hits[0]?.count ?? 0) - (a.hits[0]?.count ?? 0))
  const groups: Group[] = [{ title: m.search_together(), hits: together }, ...single]
  const asked = [...searches, ...counts, ...keys]
  return {
    groups: words.length === 0 ? [] : groups.filter(({ hits }) => hits.length > 0),
    pending: asked.some((query) => query.isFetching || query.isPlaceholderData),
    error: asked.find((query) => query.error)?.error,
  }
}
