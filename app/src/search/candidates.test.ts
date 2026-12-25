import { expect, test } from 'vitest'
import { filtersLabel } from '@/filter/describe-filter'
import type { Filter } from '@/filter/filter'
import { combine, conditionIn, meaningsOf, wordsOf } from './candidates'

const tag = (key: string, value: string): Filter => ({ key, kind: 'in', values: [value] })

test('a search has at most three words', () => {
  expect(wordsOf('  track   gravel ')).toEqual(['track', 'gravel'])
  expect(wordsOf('a b c d')).toEqual(['a', 'b', 'c'])
  expect(wordsOf(' ')).toEqual([])
})

test('conditions count as they are, single keys are searched', () => {
  expect(conditionIn('highway=track')).toEqual(tag('highway', 'track'))
  expect(conditionIn('!surface')?.kind).toBe('missing')
  expect(conditionIn('highway')).toBeUndefined()
})

test('combinations take one meaning per word and no two values of a key', () => {
  const found = combine([
    [tag('highway', 'track'), tag('railway', 'track')],
    [tag('surface', 'gravel'), tag('highway', 'gravel')],
  ])
  expect(found.map(filtersLabel)).toEqual([
    'highway=track + surface=gravel',
    'railway=track + surface=gravel',
    'railway=track + highway=gravel',
  ])
})

test('a key and its value are one tag, in any order', () => {
  const surface = meaningsOf(
    'surface',
    ['surface', 'surface:note'],
    [{ key: 'a', value: 'surface' }],
  )
  const gravel = meaningsOf('gravel', [], [{ key: 'surface', value: 'gravel' }])
  expect(surface.map(({ kind }) => kind)).toEqual(['exists', 'in'])
  for (const choices of [
    [surface, gravel],
    [gravel, surface],
  ]) {
    expect(combine(choices).map(filtersLabel)).toContain('surface=gravel')
  }
})

test('a part of a key comes after the tags', () => {
  const found = meaningsOf('speed', ['maxspeed', 'speed_kids'], [{ key: 'a', value: 'speed' }])
  expect(found.map(({ key }) => key)).toEqual(['a', 'maxspeed'])
})
