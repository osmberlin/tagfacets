import { expect, test } from 'vitest'
import { routerSearch } from '@/shared/router-search'
import { analysisSearch } from './analysis-search'

test('a link survives the round trip and stays readable', () => {
  const search = {
    dataset: 'berlin',
    filters: ['highway=track', '!surface', 'traffic_sign^1022-10'],
    types: ['way'],
    by: '1.0',
    cross: 'null',
  }
  const url = routerSearch.stringify(search)
  expect(url).toContain('filters=["highway%3Dtrack"')
  expect(analysisSearch.parse(routerSearch.parse(url))).toEqual(search)
})

test('a single text is a list with one entry, and nothing is there twice', () => {
  expect(analysisSearch.parse({ filters: 'highway' }).filters).toEqual(['highway'])
  expect(analysisSearch.parse({ filters: ['a', null, { b: 1 }] }).filters).toEqual([
    'a',
    'null',
    '{"b":1}',
  ])
  expect(analysisSearch.parse({ filters: ['a', 'b', 'a'] }).filters).toEqual(['a', 'b'])
})

test('groups are lists of conditions, also when a link gives single texts', () => {
  const groups = [['highway=track'], 'highway=path']
  expect(analysisSearch.parse({ groups }).groups).toEqual([['highway=track'], ['highway=path']])
  expect(analysisSearch.parse({ groups: 'highway' }).groups).toBeUndefined()
})

test('unknown display options fall back to the default', () => {
  const search = { cells: 'x', next: 'y', items: 'no', bare: 1 }
  expect(Object.values(analysisSearch.parse(search)).filter(Boolean)).toEqual([])
})
