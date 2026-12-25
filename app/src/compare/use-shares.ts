import { useQueries } from '@tanstack/react-query'
import { requiredKeys } from '@/analysis/selection'
import { fresh } from '@/api/fresh'
import { breakdownQuery, countQuery, keysQuery, type Selection } from '@/api/queries'
import type { Filter } from '@/filter/filter'
import { rank, type ShareList } from './rank'

/** Longest list the API returns. */
const LONGEST = 1000

type Pair = { row: string; at: number; selection: Selection; filter: Filter }

/**
 * Counts that no list holds, because a list ends after its most frequent entries. Asked one by one, so
 * that a rare entry never looks like a missing one.
 */
const useRareCounts = (pairs: Pair[]) => {
  const answers = useQueries({
    queries: pairs.map(({ selection, filter }) =>
      countQuery({ ...selection, filters: [...selection.filters, filter] }),
    ),
  }).map(fresh)
  return (row: string, at: number) => {
    const found = pairs.findIndex((pair) => pair.row === row && pair.at === at)
    return found === -1 ? 0 : answers[found]?.total
  }
}

type SharesRow = {
  id: string
  /** One count for each selection. `undefined` while it is on its way. */
  counts: (number | undefined)[]
}

const useRows = (
  selections: Selection[],
  lists: ShareList[],
  limit: number,
  filterFor: (id: string) => Filter,
  hidden?: Set<string>,
) => {
  const ranked = rank(lists, hidden)
  const ids = ranked.slice(0, limit)
  const rare = useRareCounts(
    ids.flatMap((row) =>
      selections.flatMap((selection, at) => {
        const list = lists[at]
        return !list?.loaded || list.complete || list.counts.has(row)
          ? []
          : { row, at, selection, filter: filterFor(row) }
      }),
    ),
  )
  const rows = ids.map(
    (id): SharesRow => ({
      id,
      counts: lists.map((list, at) =>
        list.loaded ? (list.counts.get(id) ?? rare(id, at)) : undefined,
      ),
    }),
  )
  return { rows, hasMore: ranked.length > limit }
}

/** How often the selections have each key, the most frequent ones first. */
export const useKeyShares = (selections: Selection[], limit: number) => {
  const queries = useQueries({
    queries: selections.map((selection) => keysQuery(selection, { limit: LONGEST })),
  })
  const answers = queries.map(fresh)
  const lists = answers.map(
    (data): ShareList => ({
      loaded: data !== undefined,
      total: data?.total ?? 0,
      complete: !data || data.distinct <= data.keys.length,
      counts: new Map(data?.keys.map(({ key, count }) => [key, count])),
    }),
  )
  // A key that every selection asks for is always at 100 %.
  const required = selections.map(({ filters }) => requiredKeys(filters))
  const everywhere = new Set(
    [...(required[0] ?? [])].filter((key) => required.every((keys) => keys.has(key))),
  )
  return {
    ...useRows(
      selections,
      lists,
      limit,
      (key) => ({ key, kind: 'exists', values: [] }),
      everywhere,
    ),
    totals: lists.map(({ total }) => total),
    bare: answers.map((data) => data?.no_other_key),
    pending: answers.includes(undefined),
    error: queries.find(({ error }) => error)?.error,
  }
}

/** How the selections split by the values of one key. */
export const useValueShares = (selections: Selection[], key: string, limit: number) => {
  const queries = useQueries({
    queries: selections.map((selection) => breakdownQuery(selection, { key, limit: LONGEST })),
  })
  const answers = queries.map(fresh)
  const lists = answers.map(
    (data): ShareList => ({
      loaded: data !== undefined,
      total: data?.total ?? 0,
      complete: !data || data.distinct <= data.values.length,
      counts: new Map(data?.values.map(({ value, count }) => [value, count])),
    }),
  )
  const { rows, hasMore } = useRows(selections, lists, limit, (value) => ({
    key,
    kind: 'in',
    values: [value],
  }))
  return {
    rows,
    hasMore,
    totals: lists.map(({ total }) => total),
    missing: answers.map((data) => data?.missing),
    /** Objects with a value that has no row. */
    others: answers.map((data, at) => {
      const listed = rows.map(({ counts }) => counts[at])
      if (!data || listed.includes(undefined)) return undefined
      return listed.reduce<number>((rest, n) => rest - (n ?? 0), data.total - data.missing)
    }),
    pending: answers.includes(undefined),
    error: queries.find(({ error }) => error)?.error,
  }
}
