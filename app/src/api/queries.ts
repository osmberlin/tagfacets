import { keepPreviousData, type QueryFunctionContext, queryOptions } from '@tanstack/react-query'
import { z } from 'zod'
import { type Filter, formatFilter } from '@/filter/filter'
import * as m from '@/paraglide/messages'
import {
  breakdownAnswer,
  countAnswer,
  datasetsAnswer,
  docsAnswer,
  itemsAnswer,
  keysAnswer,
  matrixAnswer,
  type ObjectType,
  searchAnswer,
  tagsAnswer,
} from './schemas'
import { noteVersion } from './version'

/** Which objects a question is about. */
export type Selection = { dataset: string; filters: Filter[]; types: ObjectType[] }

const problem = z.object({ error: z.string() })

const get = async <T>(
  path: string,
  answer: z.ZodType<T>,
  params: Record<string, string | number | string[]>,
  { signal, client }: Pick<QueryFunctionContext, 'signal' | 'client'>,
) => {
  const query = new URLSearchParams(
    Object.entries(params).flatMap(([name, value]) =>
      [value].flat().map((single) => [name, String(single)]),
    ),
  )
  const response = await fetch(`/api/${path}?${query}`, { signal })
  const body: unknown = await response.json().catch(() => undefined)
  // Only now that the answer is complete, see there.
  noteVersion(client, response.headers.get('ETag'))
  if (response.status === 422) throw new Error(m.query_too_broad())
  if (!response.ok) {
    const { data } = problem.safeParse(body)
    throw new Error(data?.error ?? `HTTP ${response.status}`)
  }
  return answer.parse(body)
}

const question = <T>(
  path: string,
  answer: z.ZodType<T>,
  { dataset, filters, types }: Selection,
  options: Record<string, string | number> = {},
) => {
  const params = { dataset, filter: filters.map(formatFilter), type: types, ...options }
  return queryOptions({
    queryKey: [path, params],
    queryFn: (context) => get(path, answer, params, context),
    // Keep the old numbers on screen until the new ones arrive.
    placeholderData: keepPreviousData,
  })
}

export const datasetsQuery = queryOptions({
  queryKey: ['datasets'],
  queryFn: (context) => get('datasets', datasetsAnswer, {}, context),
})

/** What the OSM wiki says about a key and its values. */
export const docsQuery = (key: string) =>
  queryOptions({
    queryKey: ['docs', key],
    queryFn: (context) => get('docs', docsAnswer, { key }, context),
  })

export const countQuery = (selection: Selection) => question('count', countAnswer, selection)

export const breakdownQuery = (
  selection: Selection,
  options: { key: string; limit: number; text?: string },
) => question('breakdown', breakdownAnswer, selection, { text: '', ...options })

export const itemsQuery = (selection: Selection, options: { key: string; limit: number }) =>
  question('items', itemsAnswer, selection, options)

export const matrixQuery = (
  selection: Selection,
  options: { row_key: string; column_key: string; rows: number; columns: number },
) => question('matrix', matrixAnswer, selection, options)

export const keysQuery = (selection: Selection, options: { limit: number; text?: string }) =>
  question('keys', keysAnswer, selection, { text: '', ...options })

/** The most frequent tags on the objects, besides the keys that the conditions ask for. */
export const tagsQuery = (selection: Selection, options: { limit: number }) =>
  question('tags', tagsAnswer, selection, options)

/** Tags of any key whose value contains a text, in the whole dataset. */
export const searchQuery = (dataset: string, options: { text: string; limit: number }) =>
  queryOptions({
    queryKey: ['search', dataset, options],
    queryFn: (context) => get('search', searchAnswer, { dataset, ...options }, context),
    placeholderData: keepPreviousData,
  })
