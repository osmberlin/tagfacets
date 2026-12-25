// Answers of the API, see `docs/api.md`.
import { z } from 'zod'

export const objectTypes = ['node', 'way', 'relation'] as const
export type ObjectType = (typeof objectTypes)[number]

const perType = z.object({ node: z.number(), way: z.number(), relation: z.number() })

const dataset = z.object({
  id: z.string(),
  region: z.string(),
  /** Seconds since 1970. */
  timestamp: z.number().nullable(),
  objects: perType,
  tagged: perType,
  tags: z.number(),
})
export type Dataset = z.infer<typeof dataset>

export const datasetsAnswer = z.object({ datasets: z.array(dataset).min(1) })

/** Keys in the question that no object has. */
const unknownKeys = z.array(z.string()).default([])

export const countAnswer = z.object({
  total: z.number(),
  by_type: perType,
  unknown_keys: unknownKeys,
})

const valueCount = z.object({ value: z.string(), count: z.number() })

export const breakdownAnswer = z.object({
  total: z.number(),
  missing: z.number(),
  distinct: z.number(),
  values: z.array(valueCount),
  other: z.number(),
  unknown_keys: unknownKeys,
})

export const itemsAnswer = z.object({
  total: z.number(),
  missing: z.number(),
  distinct: z.number(),
  items: z.array(valueCount),
  unknown_keys: unknownKeys,
})

const bucket = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('value'), value: z.string(), count: z.number() }),
  z.object({ kind: z.literal('other'), count: z.number() }),
  z.object({ kind: z.literal('missing'), count: z.number() }),
])
export type Bucket = z.infer<typeof bucket>

export const matrixAnswer = z.object({
  total: z.number(),
  rows: z.array(bucket),
  columns: z.array(bucket),
  cells: z.array(z.array(z.number())),
})

export const keysAnswer = z.object({
  total: z.number(),
  distinct: z.number(),
  keys: z.array(z.object({ key: z.string(), count: z.number(), count_all: z.number() })),
  /** Objects without any key besides those that the conditions ask for. */
  no_other_key: z.number(),
})

const tagCount = z.object({ key: z.string(), value: z.string(), count: z.number() })

export const tagsAnswer = z.object({ total: z.number(), tags: z.array(tagCount) })

export const searchAnswer = z.object({ tags: z.array(tagCount) })

const wikiPage = z.object({ title: z.string(), description: z.string() })

const wikiEntry = z.object({
  status: z.string().nullable(),
  projects: z.number(),
  en: wikiPage.nullable(),
  de: wikiPage.nullable(),
})
export type WikiEntry = z.infer<typeof wikiEntry>

export const docsAnswer = z.object({
  key: wikiEntry.nullable(),
  values: z.record(z.string(), wikiEntry),
})
