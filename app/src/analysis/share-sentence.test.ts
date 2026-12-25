import { beforeEach, expect, test } from 'vitest'
import type { Selection } from '@/api/queries'
import { parseFilter } from '@/filter/filter'
import { overwriteGetLocale } from '@/paraglide/runtime'
import { bold, plain as unmarked } from '@/shared/rich-text'
import * as sentences from './share-sentence'

const select = (filters: string[], types: Selection['types'] = []): Selection => ({
  dataset: 'berlin',
  filters: filters.flatMap((text) => parseFilter(text) ?? []),
  types,
})
const asphalt = { key: 'surface', kind: 'in', value: 'asphalt' } as const
const good = { key: 'smoothness', kind: 'in', value: 'good' } as const
/** `Intl` puts non-breaking spaces before `%`. */
const plain = (text: string) => text.replaceAll('\u00a0', ' ')

const { bucketTrait, withinKeySentence } = sentences
const shareSentence = (share: Parameters<typeof sentences.shareSentence>[0]) =>
  unmarked(sentences.shareSentence(share))
const tableSentence = (...all: Parameters<typeof sentences.tableSentence>) =>
  unmarked(sentences.tableSentence(...all))

beforeEach(() => overwriteGetLocale(() => 'en'))

test('a share names the objects that are 100 %', () => {
  const selection = select(['highway=residential'], ['way'])
  expect(shareSentence({ selection, total: 1000, count: 200, has: [asphalt] })).toBe(
    'Of all 1,000 ways with the tag highway=residential, 20% (200) have the tag surface=asphalt.',
  )
  overwriteGetLocale(() => 'de')
  expect(plain(shareSentence({ selection, total: 1000, count: 200, has: [asphalt] }))).toBe(
    'Von allen 1.000 Ways mit dem Tag highway=residential haben 20 % (200) das Tag surface=asphalt.',
  )
})

test('the same cell reads differently by row, by column and by table', () => {
  const selection = select(['highway=cycleway'])
  const read = (
    total: number,
    has: Parameters<typeof shareSentence>[0]['has'],
    within?: typeof asphalt | typeof good,
  ) => shareSentence({ selection, total, count: 50, has, within })
  expect(read(200, [good], asphalt)).toBe(
    'Of all 200 objects with the tag highway=cycleway and with the tag surface=asphalt, 25% (50) have the tag smoothness=good.',
  )
  expect(read(100, [asphalt], good)).toBe(
    'Of all 100 objects with the tag highway=cycleway and with the tag smoothness=good, 50% (50) have the tag surface=asphalt.',
  )
  expect(read(1000, [asphalt, good])).toBe(
    'Of all 1,000 objects with the tag highway=cycleway, 5% (50) have the tag surface=asphalt and the tag smoothness=good.',
  )
})

test('missing keys, rarer values and tiny shares have words', () => {
  overwriteGetLocale(() => 'de')
  const missing = bucketTrait('surface', { kind: 'missing', count: 1 })
  const rest = bucketTrait('smoothness', { kind: 'other', count: 1 })
  expect(
    plain(
      shareSentence({
        selection: select(['highway']),
        within: missing,
        total: 100_000,
        count: 1,
        has: [rest],
      }),
    ),
  ).toBe(
    'Von allen 100.000 Objekten mit dem Key highway und ohne den Key surface haben weniger als 0,1 % (1) einen anderen Wert für smoothness als die gezeigten.',
  )
})

test('conditions that the row already says are not repeated', () => {
  const selection = select(['surface', 'surface!=mud'])
  expect(shareSentence({ selection, within: asphalt, total: 10, count: 10, has: [good] })).toBe(
    'Of all 10 objects with the tag surface=asphalt, 100% (10) have the tag smoothness=good.',
  )
})

test('no conditions, many conditions and a single object', () => {
  expect(tableSentence(select([]), 5000)).toBe('The whole table counts 5,000 objects with tags.')
  expect(tableSentence(select(['a', 'b', 'c', 'd'], ['node', 'way']), 5)).toBe(
    'The whole table counts 5 nodes and ways in your selection (4 conditions).',
  )
  expect(
    shareSentence({ selection: select(['a=1|2|3|4']), total: 1, count: 1, has: [asphalt] }),
  ).toBe('Of only 1 object with a = 1, 2, 3, or 1 more, 100% (1) have the tag surface=asphalt.')
  expect(withinKeySentence('surface', 1, 4)).toBe(
    'Counting only the 4 with the key surface, it is 25%.',
  )
})

test('every kind of condition fits into the sentence', () => {
  const filters = ['name~straße', 'traffic_sign^240', 'surface!=asphalt|paved']
  expect(tableSentence(select(filters), 7)).toBe(
    'The whole table counts 7 objects with the text “straße” in name, with the entry 240 in traffic_sign, and with a value for surface other than asphalt or paved.',
  )
  overwriteGetLocale(() => 'de')
  expect(tableSentence(select(filters), 7)).toBe(
    'Die ganze Tabelle besteht aus 7 Objekten mit dem Text „straße“ in name, mit dem Eintrag 240 in traffic_sign und mit einem anderen Wert für surface als asphalt oder paved.',
  )
})

test('objects without another tag have words too', () => {
  const selection = select(['highway=track'], ['way'])
  const share = { selection, total: 1000, count: 106, has: [{ kind: 'bare' as const }] }
  expect(shareSentence(share)).toBe(
    'Of all 1,000 ways with the tag highway=track, 10.6% (106) have no other tag.',
  )
})

test('the share and what is 100 % stand out', () => {
  const selection = select(['highway=residential'], ['way'])
  const text = sentences.shareSentence({ selection, total: 1000, count: 200, has: [asphalt] })
  expect(text).toContain(`Of all ${bold('1,000 ways')} with`)
  expect(text).toContain(`${bold('20%')} (200)`)
})
