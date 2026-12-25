import { experimental_createQueryPersister } from '@tanstack/query-persist-client-core'
import { queryOptions } from '@tanstack/react-query'
import type { Filter } from '@/filter/filter'
import { chronologyAnswer, monthly } from './monthly'

const DAY = 24 * 60 * 60_000

// Taginfo counts once a day and an answer has up to 250 kB, so it is worth keeping between visits.
// Private windows can refuse storage: then every visit asks again.
const storage = {
  getItem: (key: string) => {
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  },
  setItem: (key: string, value: string) => {
    try {
      localStorage.setItem(key, value)
    } catch {
      // Full or refused.
    }
  },
  removeItem: (key: string) => {
    try {
      localStorage.removeItem(key)
    } catch {
      // Refused.
    }
  },
  entries: () => {
    try {
      return Object.entries(localStorage)
    } catch {
      return []
    }
  },
}

const persister = experimental_createQueryPersister({
  storage,
  maxAge: 7 * DAY,
  prefix: 'tagfacets-taginfo',
})

/** Throws away what is too old, so that tags nobody asks for any more take no space. */
export const cleanUpChronologies = () => persister.persisterGc()

/** Taginfo knows the history of keys and of tags, not of other conditions. */
export const hasChronology = ({ kind, values }: Filter) =>
  kind === 'exists' || (kind === 'in' && values.length === 1 && values[0] !== '')

/** How often a key or a tag was used in the whole world, month by month. */
export const chronologyQuery = ({ key, values: [value] }: Filter) =>
  queryOptions({
    queryKey: ['taginfo-chronology', key, value ?? null],
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams(value === undefined ? { key } : { key, value })
      const kind = value === undefined ? 'key' : 'tag'
      const response = await fetch(
        `https://taginfo.openstreetmap.org/api/4/${kind}/chronology?${params}`,
        { signal },
      )
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return monthly(chronologyAnswer.parse(await response.json()))
    },
    staleTime: DAY,
    gcTime: DAY,
    persister: persister.persisterFn,
  })
