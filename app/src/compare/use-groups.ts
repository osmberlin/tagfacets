import { useQuery } from '@tanstack/react-query'
import { FIRST_ENTRIES } from '@/analysis/page-queries'
import { lastStep, withoutLast } from '@/analysis/selection'
import { useAnalysis } from '@/analysis/use-analysis'
import { fresh } from '@/api/fresh'
import { breakdownQuery } from '@/api/queries'
import type { Filter } from '@/filter/filter'
import { readGroups, writeGroups } from './groups'

/** The key that a comparison without a question starts with: the best known one. */
const DEFAULT_KEY = 'highway'

/**
 * The groups from the URL. Without them, the question itself and its most frequent siblings:
 * `highway=track` next to `highway=service` and so on.
 */
export const useGroups = () => {
  const { selection, search, update } = useAnalysis()
  const last = lastStep(selection)
  const before = last ? withoutLast(selection) : { ...selection, filters: [] }
  const key = last?.key ?? DEFAULT_KEY
  const isDefault = search.groups === undefined
  const siblings = fresh(
    useQuery({ ...breakdownQuery(before, { key, limit: FIRST_ENTRIES }), enabled: isDefault }),
  )
  const others = (siblings?.values ?? [])
    .filter(({ value }) => value !== last?.values[0])
    .map(({ value }): Filter[] => [...before.filters, { key, kind: 'in', values: [value] }])
  const own = selection.filters.length > 0 ? [selection.filters] : []
  return {
    groups: search.groups ? readGroups(search.groups) : [...own, ...others].slice(0, 4),
    isLoading: isDefault && !siblings,
    setGroups: (next: Filter[][]) => update({ groups: writeGroups(next), areas: undefined }),
  }
}
