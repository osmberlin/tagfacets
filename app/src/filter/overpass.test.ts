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
  expect(conditions('s^DE:240')).toBe('["s"~"(^|[;,|]) *([a-z]{2}: *)?240 *($|[;,|])",i]')
  expect(conditions('s^240;250')?.match(/\["s"/g)).toHaveLength(2)
  expect(conditions('note=')).toBe('["note"~"^()$"]')
  expect(conditions('!surface')).toBe('[~"."~"."][!"surface"]')
})

test('asks for the chosen types', () => {
  expect(overpassQuery([], ['way', 'node'])).toContain('way[~"."~"."]({{bbox}});\n  node[')
})
