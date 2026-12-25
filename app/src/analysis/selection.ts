import type { Selection } from '@/api/queries'
import { objectTypes } from '@/api/schemas'
import { parseFilter } from '@/filter/filter'

type Search = { filters?: string[] | undefined; types?: string[] | undefined }

/** The selected objects, as the URL names them. Leaves out what it cannot read. */
export const readSelection = (dataset: string, { filters, types }: Search): Selection => ({
  dataset,
  filters: (filters ?? []).flatMap((text) => parseFilter(text) ?? []),
  types: objectTypes.filter((type) => types?.includes(type)),
})
