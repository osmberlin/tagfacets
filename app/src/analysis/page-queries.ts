import type { QueryClient } from '@tanstack/react-query'
import type { z } from 'zod'
import {
  breakdownQuery,
  countQuery,
  docsQuery,
  itemsQuery,
  keysQuery,
  matrixQuery,
  tagsQuery,
} from '@/api/queries'
import type { analysisSearch } from './analysis-search'
import { lastStep, readSelection, withoutLast } from './selection'

/** How long lists are at first. */
export const FIRST_ENTRIES = 14
export const TABLE_SIZE = { rows: 12, columns: 8 }

/**
 * Ask what the page will show at once, without waiting for the list of datasets. Links always name
 * their dataset; without one, the page asks when it knows the default. What a view works out from an
 * answer, it asks later itself.
 */
export const startQueries = (
  client: QueryClient,
  path: string,
  search: z.output<typeof analysisSearch>,
) => {
  const { dataset, by, cross, items, next } = search
  if (dataset === undefined || !['/browse', '/table'].includes(path)) return
  const selection = readSelection(dataset, search)
  void client.prefetchQuery(countQuery(selection))
  void client.prefetchQuery(keysQuery(selection, { limit: FIRST_ENTRIES }))
  if (path === '/table') {
    if (by === undefined || cross === undefined) return
    void client.prefetchQuery(
      matrixQuery(selection, { row_key: by, column_key: cross, ...TABLE_SIZE }),
    )
    return
  }
  const last = lastStep(selection)
  if (last) {
    const before = withoutLast(selection)
    void client.prefetchQuery(keysQuery(before, { limit: FIRST_ENTRIES }))
    void client.prefetchQuery(breakdownQuery(before, { key: last.key, limit: FIRST_ENTRIES }))
  }
  if (next) void client.prefetchQuery(tagsQuery(selection, { limit: FIRST_ENTRIES }))
  if (by === undefined) return
  void client.prefetchQuery(docsQuery(by))
  if (items) void client.prefetchQuery(itemsQuery(selection, { key: by, limit: FIRST_ENTRIES }))
  else void client.prefetchQuery(breakdownQuery(selection, { key: by, limit: FIRST_ENTRIES }))
}
