import { expect, test } from 'vitest'
import { regionLabel, statesOf } from './region'

test('regions get readable names', () => {
  expect(regionLabel('germany')).toBe('Germany')
  expect(regionLabel('berlin')).toBe('Berlin')
  expect(regionLabel('baden-wuerttemberg')).toBe('Baden Wuerttemberg')
})

test('the states of a region follow each other in time', () => {
  const none = { node: 0, way: 0, relation: 0 }
  const state = (id: string, region: string, timestamp: number | null) => ({
    id,
    region,
    timestamp,
    objects: none,
    tagged: none,
    tags: 0,
  })
  const datasets = [
    state('berlin', 'berlin', 30),
    state('berlin-2014', 'berlin', 10),
    state('berlin-old', 'berlin', null),
    state('germany', 'germany', 20),
  ]
  expect(statesOf(datasets, 'berlin').map(({ id }) => id)).toEqual(['berlin-2014', 'berlin'])
})
