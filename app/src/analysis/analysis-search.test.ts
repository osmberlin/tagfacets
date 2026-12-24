import { expect, test } from 'vitest'
import { routerSearch } from '@/shared/router-search'
import { analysisSearch } from './analysis-search'

test('a link survives the round trip and stays readable', () => {
  const search = {
    dataset: 'berlin',
    filters: ['highway=track', '!surface', 'traffic_sign^1022-10'],
    types: ['way'],
    by: '2026',
    cross: 'true',
  }
  const url = routerSearch.stringify(search)
  expect(url).toContain('filters=["highway%3Dtrack"')
  expect(analysisSearch.parse(routerSearch.parse(url))).toEqual(search)
})

test('broken parts are dropped', () => {
  expect(
    analysisSearch.parse({ filters: ['=x', 'highway'], types: ['area'], cells: 'x', by: 'a' }),
  ).toEqual({ filters: ['highway'], by: 'a' })
  expect(analysisSearch.parse({ filters: 'highway' })).toEqual({})
})
