import { describe, expect, test } from 'vitest'
import syntax from '../../../testdata/filter-syntax.json'
import { formatFilter, narrow, parseFilter } from './filter'

describe('filter text', () => {
  test.each(syntax.valid)('$text', ({ text, key, kind, values, canonical }) => {
    const filter = parseFilter(text)
    expect(filter).toEqual({ key, kind, values })
    expect(filter && formatFilter(filter)).toBe(canonical ?? text)
  })

  test.each(syntax.invalid)('rejects "%s"', (text) => {
    expect(parseFilter(text)).toBeUndefined()
  })
})

test('a new condition never widens the selection', () => {
  const add = (before: string[], added: string) =>
    narrow(
      before.flatMap((text) => parseFilter(text) ?? []),
      parseFilter(added)!,
    ).map(formatFilter)

  // Dropped: the new condition says the same or more.
  expect(add(['highway', 'surface'], 'surface=gravel')).toEqual(['highway', 'surface=gravel'])
  expect(add(['surface=gravel|dirt'], 'surface=dirt')).toEqual(['surface=dirt'])
  expect(add(['surface!=gravel'], 'surface=dirt')).toEqual(['surface=dirt'])
  expect(add(['s'], 's^240')).toEqual(['s^240'])
  expect(add(['s^240'], 's^240')).toEqual(['s^240'])
  // Kept: both must hold, even if nothing is left.
  expect(add(['s^240'], 's^1022-10')).toEqual(['s^240', 's^1022-10'])
  expect(add(['s=240,1022-10'], 's^240')).toEqual(['s=240,1022-10', 's^240'])
  expect(add(['s!=240'], 's^240')).toEqual(['s!=240', 's^240'])
  expect(add(['surface=gravel'], '!surface')).toEqual(['surface=gravel', '!surface'])
  expect(add(['surface'], '!surface')).toEqual(['surface', '!surface'])
})
