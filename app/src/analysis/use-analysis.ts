import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, useNavigate } from '@tanstack/react-router'
import { datasetsQuery } from '@/api/queries'
import { type Dataset, objectTypes } from '@/api/schemas'
import { type Filter, narrow, parseFilter } from '@/filter/filter'
import { hasChronology } from '@/taginfo/chronology-query'
import type { AnalysisSearch } from './analysis-search'
import { readSelection, writeFilters } from './selection'

// All views share the search parameters of the root route.
const root = getRouteApi('__root__')

const size = ({ tagged }: Dataset) => tagged.node + tagged.way + tagged.relation
const largest = (datasets: Dataset[]) =>
  datasets.reduce<Dataset | undefined>(
    (best, next) => (best && size(best) >= size(next) ? best : next),
    undefined,
  )

/** The datasets and the one the URL asks for: `undefined` if the server does not have it. */
export const useDataset = () => {
  const { dataset: id } = root.useSearch()
  const { datasets } = useSuspenseQuery(datasetsQuery).data
  return {
    datasets,
    id,
    dataset: id === undefined ? largest(datasets) : datasets.find((d) => d.id === id),
  }
}

/** The current question, read from the URL, and the ways to change it. */
export const useAnalysis = () => {
  const search = root.useSearch()
  const navigate = useNavigate()
  const { datasets, dataset } = useDataset()
  if (!dataset) throw new Error('only for pages with a known dataset')

  const texts = search.filters ?? []
  const selection = readSelection(dataset.id, search)
  /** Parts of the URL that mean nothing here. */
  const ignored = [
    ...texts.filter((text) => !parseFilter(text)),
    ...(search.types ?? []).filter((type) => !objectTypes.some((known) => known === type)),
    ...(search.groups ?? []).flat().filter((text) => !parseFilter(text)),
    ...(search.areas ?? []).filter((id) => !datasets.some((known) => known.id === id)),
    ...(search.tags ?? []).filter((text) => {
      const tag = parseFilter(text)
      return !tag || !hasChronology(tag)
    }),
  ]

  /** Names the dataset, so that a shared link keeps its numbers when the server gets more of them. */
  const changed = (changes: Partial<AnalysisSearch>) => (before: AnalysisSearch) => ({
    ...before,
    dataset: dataset.id,
    // An open detail belongs to the key it was chosen under.
    ...('by' in changes && { pick: undefined, bare: undefined }),
    ...changes,
  })
  /** Change parts of the question. `undefined` removes a part from the URL. */
  const update = (changes: Partial<AnalysisSearch>) =>
    void navigate({ to: '.', search: changed(changes) })
  /** Change how the answer looks. The back button skips such changes. */
  const adjust = (changes: Partial<AnalysisSearch>) =>
    void navigate({ to: '.', search: changed(changes), replace: true })
  const setFilters = (next: Filter[], changes: Partial<AnalysisSearch> = {}) =>
    update({ filters: writeFilters(next), pick: undefined, bare: undefined, ...changes })

  return {
    dataset,
    selection,
    search,
    ignored,
    changed,
    update,
    adjust,
    setFilters,
    addFilter: (filter: Filter) => setFilters(narrow(selection.filters, filter)),
  }
}
