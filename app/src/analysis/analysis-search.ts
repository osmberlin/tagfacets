import { z } from 'zod'

// The router turns bare digits and `true` into numbers and booleans. Keys and values are text.
const text = z.union([z.string(), z.number(), z.boolean()]).transform(String)

/** Anything else in a list becomes text too, so that it can be reported instead of lost. */
const entry = z.union([text, z.unknown().transform((other) => JSON.stringify(other) ?? '')])

/** A list, also when a link gives only one text. */
const texts = z
  .union([z.array(entry), text.transform((single) => [single])])
  .transform((all) => [...new Set(all)])
const list = texts.optional().catch(undefined)

export const cellModes = ['count', 'row', 'column'] as const

/**
 * Everything a shared link carries, the same for all views, so that a question survives the change
 * from one view to the next. `useAnalysis` reports conditions and types it does not know, because
 * without them the numbers answer another question.
 */
export const analysisSearch = z.object({
  /** Dataset id. Default: the largest one. */
  dataset: text.optional().catch(undefined),
  /** Conditions in their text form. */
  filters: list,
  types: list,
  /** Key to split by: the rows of the cross table. */
  by: text.optional().catch(undefined),
  /** Key for the columns of the cross table. */
  cross: text.optional().catch(undefined),
  /** Split by the items inside the values. */
  items: z.literal(true).optional().catch(undefined),
  /** What the cross table shows. Default: `row`. */
  cells: z.enum(cellModes).optional().catch(undefined),
  /** Browse: the condition whose details are open, in its text form. */
  pick: text.optional().catch(undefined),
  /** Browse: the details of the objects without another tag are open. */
  bare: z.literal(true).optional().catch(undefined),
  /** Browse: list whole tags instead of keys as the next step. */
  next: z.literal('tags').optional().catch(undefined),
  /** Compare: groups of objects, each a list of conditions. Default: siblings of the question. */
  groups: z.array(texts).optional().catch(undefined),
  /** Compare: these datasets instead of groups of tags. */
  areas: list,
  /** History: tags to follow worldwide, in the text form of a condition. */
  tags: list,
})
export type AnalysisSearch = z.input<typeof analysisSearch>
