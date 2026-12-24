import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { datasetsQuery, type Selection } from '@/api/queries'
import { addFilter, type Filter, formatFilter, parseFilter } from '@/filter/filter'
import type { AnalysisSearch } from './analysis-search'

const route = getRouteApi('/')

/** The current question, read from the URL, and the ways to change it. */
export const useAnalysis = () => {
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const { datasets } = useSuspenseQuery(datasetsQuery).data
  const dataset = datasets.find(({ id }) => id === search.dataset) ?? datasets[0]
  if (!dataset) throw new Error('the server has no dataset')

  const filters = (search.filters ?? []).flatMap((text) => parseFilter(text) ?? [])
  const selection: Selection = { dataset: dataset.id, filters, types: search.types ?? [] }

  /** Change parts of the question. `undefined` removes a part from the URL. */
  const update = (changes: Partial<AnalysisSearch>) =>
    void navigate({ search: (before) => ({ ...before, ...changes }), replace: true })
  const setFilters = (next: Filter[]) =>
    update({ filters: next.length === 0 ? undefined : next.map(formatFilter) })

  return {
    datasets,
    dataset,
    selection,
    search,
    update,
    setFilters,
    addFilter: (filter: Filter) => setFilters(addFilter(filters, filter)),
  }
}
