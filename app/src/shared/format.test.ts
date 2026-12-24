import { expect, test } from 'vitest'
import { formatShare } from './format'

test('shares never round to nothing or to everything', () => {
  expect(formatShare(0, 10)).toBe('0%')
  expect(formatShare(1, 1_000_000)).toBe('< 0.1%')
  expect(formatShare(999_999, 1_000_000)).toBe('> 99.9%')
  expect(formatShare(10, 10)).toBe('100%')
  expect(formatShare(0, 0)).toBe('–')
})
