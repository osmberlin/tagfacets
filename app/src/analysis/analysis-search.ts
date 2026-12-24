import { z } from 'zod'

// The router turns bare digits and `true` into numbers and booleans. Keys and values are text.
const text = z.union([z.string(), z.number(), z.boolean()]).transform(String)

/** Anything else in a list becomes text too, so that it can be reported instead of lost. */
const entry = z.union([text, z.unknown().transform((other) => JSON.stringify(other) ?? '')])

/** A list, also when a link gives only one text. */
const texts = z
  .union([z.array(entry), text.transform((single) => [single])])
  .transform((all) => [...new Set(all)])

export const cellModes = ['count', 'row', 'column'] as const

/**
 * Everything a shared link carries. `useAnalysis` reports conditions and types it does not know,
 * because without them the numbers answer another question.
 */
export const analysisSearch = z
  .object({
    /** Dataset id. Default: the first one. */
    dataset: text.optional().catch(undefined),
    /** Conditions in their text form. */
    filters: texts.optional().catch(undefined),
    types: texts.optional().catch(undefined),
    /** Key to split by. */
    by: text.optional().catch(undefined),
    /** Second key, which turns the split into a cross table. */
    cross: text.optional().catch(undefined),
    /** Split by the items inside the values. */
    items: z.literal(true).optional().catch(undefined),
    /** What the cross table shows. Default: `count`. */
    cells: z.enum(cellModes).optional().catch(undefined),
  })
  // A cross table needs a first key and splits by whole values.
  .transform((search) => {
    const cross = search.by === undefined ? undefined : search.cross
    return cross === undefined
      ? { ...search, cross, cells: undefined }
      : { ...search, cross, items: undefined }
  })
export type AnalysisSearch = z.input<typeof analysisSearch>
