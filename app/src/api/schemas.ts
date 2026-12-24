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

export const countAnswer = z.object({
  total: z.number(),
  by_type: perType,
  /** Keys in the question that no object has. */
  unknown_keys: z.array(z.string()).default([]),
})

const valueCount = z.object({ value: z.string(), count: z.number() })

export const breakdownAnswer = z.object({
  total: z.number(),
  missing: z.number(),
  distinct: z.number(),
  values: z.array(valueCount),
  other: z.number(),
})

export const itemsAnswer = z.object({
  total: z.number(),
  missing: z.number(),
  distinct: z.number(),
  items: z.array(valueCount),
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
})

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
