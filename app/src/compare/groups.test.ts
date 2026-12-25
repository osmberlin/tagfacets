import { expect, test } from 'vitest'
import { readGroups, writeGroups } from './groups'

test('a group is there once, and what is no condition goes away', () => {
  const groups = readGroups([['a=1'], ['a'], ['a=1'], ['=x'], []])
  expect(writeGroups(groups)).toEqual([['a=1'], ['a']])
})

test('with too many groups the newest ones stay', () => {
  const groups = Array.from({ length: 8 }, (_, i) => readGroups([[`a=${i}`]])).flat()
  expect(writeGroups(groups)[0]).toEqual(['a=2'])
  expect(writeGroups(groups)).toHaveLength(6)
})
