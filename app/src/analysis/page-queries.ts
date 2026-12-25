import type { QueryClient } from '@tanstack/react-query'
import type { z } from 'zod'
import {
  breakdownQuery,
  countQuery,
  docsQuery,
  itemsQuery,
  keysQuery,
  matrixQuery,
} from '@/api/queries'
import type { analysisSearch } from './analysis-search'
import { readSelection } from './selection'

/** How much each part of the page asks for at first. */
export const FIRST_VALUES = 20
export const FIRST_KEYS = 25
export const TABLE_SIZE = { rows: 12, columns: 8 }

/**
 * Ask everything the page will show at once, without waiting for the list of datasets. Links always
 * name their dataset; without one, the page asks when it knows the default.
 */
export const startQueries = (client: QueryClient, search: z.output<typeof analysisSearch>) => {
  const { dataset, by, cross, items } = search
  if (dataset === undefined) return
  const selection = readSelection(dataset, search)
  void client.prefetchQuery(countQuery(selection))
  void client.prefetchQuery(keysQuery(selection, { limit: FIRST_KEYS }))
  if (by === undefined) return
  void client.prefetchQuery(docsQuery(by))
  if (cross !== undefined) {
    void client.prefetchQuery(docsQuery(cross))
    void client.prefetchQuery(
      matrixQuery(selection, { row_key: by, column_key: cross, ...TABLE_SIZE }),
    )
  } else if (items) {
    void client.prefetchQuery(itemsQuery(selection, { key: by, limit: FIRST_VALUES }))
  } else {
    void client.prefetchQuery(breakdownQuery(selection, { key: by, limit: FIRST_VALUES }))
  }
}
