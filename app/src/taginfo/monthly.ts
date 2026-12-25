import { z } from 'zod'

/** Daily changes of the number of objects with a tag, as Taginfo reports them. */
export const chronologyAnswer = z.object({
  data_until: z.string(),
  data: z.array(
    z.object({ date: z.string(), nodes: z.number(), ways: z.number(), relations: z.number() }),
  ),
})

export type Chronology = {
  /** The first month with data, as months since the year 0. */
  first: number
  /** Number of objects at the end of each month. */
  counts: number[]
  /** Day of the last count. */
  until: string
}

/** `2026-12-24` → months since the year 0. */
export const monthOf = (date: string) =>
  Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1

/** Sums the changes up and keeps one number per month, so that a tag needs little storage. */
export const monthly = ({ data, data_until }: z.output<typeof chronologyAnswer>): Chronology => {
  const until = data_until.slice(0, 10)
  const changes = new Map<number, number>()
  for (const { date, nodes, ways, relations } of data) {
    const month = monthOf(date)
    changes.set(month, (changes.get(month) ?? 0) + nodes + ways + relations)
  }
  if (changes.size === 0) return { first: monthOf(until), counts: [0], until }
  const first = Math.min(...changes.keys())
  const last = Math.max(monthOf(until), ...changes.keys())
  let count = 0
  const counts = Array.from({ length: last - first + 1 }, (_, i) => {
    count += changes.get(first + i) ?? 0
    return count
  })
  return { first, counts, until }
}

/** The number of objects at the end of a month: none before the first one, the latest after the last. */
export const countIn = ({ first, counts }: Chronology, month: number) =>
  month < first ? 0 : (counts[Math.min(month - first, counts.length - 1)] ?? 0)
