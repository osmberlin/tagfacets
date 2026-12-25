import { useQuery } from '@tanstack/react-query'
import { countQuery, type Selection } from '@/api/queries'
import type { Filter } from '@/filter/filter'

/**
 * The count of the selected entry when the list ends before it, so that a column always shows where
 * the path goes on. `undefined` while it is not needed or on its way.
 */
export const usePinned = (selection: Selection, selected: Filter | undefined, listed: boolean) => {
  const { data, isPlaceholderData } = useQuery({
    ...countQuery({
      ...selection,
      filters: [...selection.filters, ...(selected ? [selected] : [])],
    }),
    enabled: selected !== undefined && !listed,
  })
  return selected === undefined || listed || isPlaceholderData ? undefined : data?.total
}
