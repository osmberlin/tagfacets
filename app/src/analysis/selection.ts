import type { Selection } from '@/api/queries'
import { objectTypes } from '@/api/schemas'
import { type Filter, formatFilter, parseFilter } from '@/filter/filter'

type Search = { filters?: string[] | undefined; types?: string[] | undefined }

export const readFilters = (texts: string[] | undefined) =>
  (texts ?? []).flatMap((text) => parseFilter(text) ?? [])

/** Leaves the part out of the URL when it is empty. */
export const writeFilters = (filters: Filter[]) =>
  filters.length === 0 ? undefined : filters.map(formatFilter)

/** The selected objects, as the URL names them. Leaves out what it cannot read. */
export const readSelection = (dataset: string, { filters, types }: Search): Selection => ({
  dataset,
  filters: readFilters(filters),
  types: objectTypes.filter((type) => types?.includes(type)),
})

/** Keys that every selected object has. They say nothing new in a list of keys. */
export const requiredKeys = (filters: Filter[]) =>
  new Set(filters.filter(({ kind }) => kind !== 'missing').map(({ key }) => key))

/** The last condition, if it is one step of browsing: a single value or a missing key. */
export const lastStep = ({ filters }: Selection) => {
  const last = filters.at(-1)
  const isStep = last?.kind === 'missing' || (last?.kind === 'in' && last.values.length === 1)
  return isStep ? last : undefined
}

export const withoutLast = (selection: Selection): Selection => ({
  ...selection,
  filters: selection.filters.slice(0, -1),
})
