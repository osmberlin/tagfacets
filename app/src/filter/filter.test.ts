import { describe, expect, test } from 'vitest'
import syntax from '../../../testdata/filter-syntax.json'
import { addFilter, formatFilter, parseFilter } from './filter'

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

describe('addFilter', () => {
  const add = (before: string[], added: string) =>
    addFilter(
      before.flatMap((text) => parseFilter(text) ?? []),
      parseFilter(added)!,
    ).map(formatFilter)

  test('replaces a condition on the same key', () => {
    expect(add(['highway', 'surface'], 'surface=gravel')).toEqual(['highway', 'surface=gravel'])
    expect(add(['surface=gravel'], '!surface')).toEqual(['!surface'])
  })

  test('keeps several items of one key, but none twice', () => {
    expect(add(['s^240'], 's^1022-10')).toEqual(['s^240', 's^1022-10'])
    expect(add(['s^240'], 's^240')).toEqual(['s^240'])
    expect(add(['s'], 's^240')).toEqual(['s^240'])
  })
})
