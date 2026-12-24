import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { datasetsQuery, type Selection } from '@/api/queries'
import { objectTypes } from '@/api/schemas'
import { type Filter, formatFilter, narrow, parseFilter } from '@/filter/filter'
import type { AnalysisSearch } from './analysis-search'

const route = getRouteApi('/')

/** The datasets and the one the URL asks for: `undefined` if the server does not have it. */
export const useDataset = () => {
  const { dataset: id } = route.useSearch()
  const { datasets } = useSuspenseQuery(datasetsQuery).data
  return {
    datasets,
    id,
    dataset: id === undefined ? datasets[0] : datasets.find((d) => d.id === id),
  }
}

/** The current question, read from the URL, and the ways to change it. */
export const useAnalysis = () => {
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const { dataset } = useDataset()
  if (!dataset) throw new Error('only for pages with a known dataset')

  const texts = search.filters ?? []
  const filters = texts.flatMap((text) => parseFilter(text) ?? [])
  const types = objectTypes.filter((type) => search.types?.includes(type))
  const selection: Selection = { dataset: dataset.id, filters, types }
  /** Parts of the URL that mean nothing here. */
  const ignored = [
    ...texts.filter((text) => !parseFilter(text)),
    ...(search.types ?? []).filter((type) => !objectTypes.some((known) => known === type)),
  ]

  /**
   * Change parts of the question. `undefined` removes a part from the URL. Names the dataset, so that
   * a shared link keeps its numbers when the server gets more datasets.
   */
  const update = (changes: Partial<AnalysisSearch>) =>
    void navigate({
      search: (before) => ({ ...before, dataset: dataset.id, ...changes }),
      replace: true,
    })
  const setFilters = (next: Filter[]) =>
    update({ filters: next.length === 0 ? undefined : next.map(formatFilter) })

  return {
    selection,
    search,
    ignored,
    update,
    setFilters,
    addFilter: (filter: Filter) => setFilters(narrow(filters, filter)),
  }
}
