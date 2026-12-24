import { expect, test } from 'vitest'
import { parseFilter } from './filter'
import { overpassQuery } from './overpass'

const conditions = (...filters: string[]) =>
  overpassQuery(
    filters.flatMap((text) => parseFilter(text) ?? []),
    [],
  ).match(/nwr(.*)\(\{\{bbox/)?.[1]

test('translates every kind of condition', () => {
  expect(conditions('highway=track', '!surface')).toBe('["highway"="track"][!"surface"]')
  expect(conditions('surface=a.b|c')).toBe(String.raw`["surface"~"^(a\\.b|c)$"]`)
  expect(conditions('surface!=a')).toBe('["surface"]["surface"!~"^(a)$"]')
  expect(conditions('name~x"')).toBe(String.raw`["name"~"x\"",i]`)
  expect(conditions('s^240')).toBe('["s"~"(^|[^A-Za-z0-9.-])240($|[^A-Za-z0-9.-])",i]')
  expect(conditions('!surface')).toBe('[~"."~"."][!"surface"]')
})

test('asks for the chosen types', () => {
  expect(overpassQuery([], ['way', 'node'])).toContain('way[~"."~"."]({{bbox}});\n  node[')
})
