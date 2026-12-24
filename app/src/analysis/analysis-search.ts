import { z } from 'zod'
import { objectTypes } from '@/api/schemas'
import { formatFilter, parseFilter } from '@/filter/filter'

// The router turns bare digits and `true` into numbers and booleans. Keys and values are text.
const text = z.union([z.string(), z.number(), z.boolean()]).transform(String)

const filters = z
  .array(text)
  .transform((texts) => texts.flatMap((single) => parseFilter(single) ?? []).map(formatFilter))

export const cellModes = ['count', 'row', 'column'] as const

/** Everything a shared link carries. Broken parts are dropped, the rest still works. */
export const analysisSearch = z.object({
  /** Dataset id. Default: the first one. */
  dataset: text.optional().catch(undefined),
  /** Conditions in their text form. */
  filters: filters.optional().catch(undefined),
  types: z.array(z.enum(objectTypes)).optional().catch(undefined),
  /** Key to split by. */
  by: text.optional().catch(undefined),
  /** Second key, which turns the split into a cross table. */
  cross: text.optional().catch(undefined),
  /** Split by the items inside the values. */
  items: z.literal(true).optional().catch(undefined),
  /** What the cross table shows. Default: `count`. */
  cells: z.enum(cellModes).optional().catch(undefined),
})
export type AnalysisSearch = z.infer<typeof analysisSearch>
