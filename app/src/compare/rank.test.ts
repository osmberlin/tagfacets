import { expect, test } from 'vitest'
import { rank } from './rank'

const list = (total: number, counts: Record<string, number>) => ({
  loaded: true,
  total,
  complete: true,
  counts: new Map(Object.entries(counts)),
})

test('a small group is as important as a large one', () => {
  const large = list(1000, { surface: 500, lit: 100 })
  const small = list(10, { segregated: 9, surface: 1 })
  expect(rank([large, small])).toEqual(['segregated', 'surface', 'lit'])
})

test('hidden entries stay out', () => {
  expect(rank([list(10, { highway: 10, surface: 5 })], new Set(['highway']))).toEqual(['surface'])
})
