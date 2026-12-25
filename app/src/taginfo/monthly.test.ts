import { expect, test } from 'vitest'
import { countIn, monthly, monthOf } from './monthly'

const day = (date: string, nodes: number, ways = 0) => ({ date, nodes, ways, relations: 0 })

test('changes add up to one number for each month, also for quiet months', () => {
  const chronology = monthly({
    data_until: '2021-03-15T23:59:59Z',
    data: [day('2020-11-02', 2, 1), day('2020-11-30', 4), day('2021-01-05', -1)],
  })
  expect(chronology).toEqual({
    first: monthOf('2020-11-01'),
    counts: [7, 7, 6, 6, 6],
    until: '2021-03-15',
  })
  expect(countIn(chronology, monthOf('2020-10-01'))).toBe(0)
  expect(countIn(chronology, monthOf('2020-12-01'))).toBe(7)
  expect(countIn(chronology, monthOf('2022-01-01'))).toBe(6)
})

test('a tag that nobody used has no objects', () => {
  expect(monthly({ data_until: '2021-03-15', data: [] }).counts).toEqual([0])
})
