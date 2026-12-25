import { getLocale } from '@/paraglide/runtime'

export const formatCount = (n: number) => new Intl.NumberFormat(getLocale()).format(n)

/** `n` as a share of `total`. Tiny shares never look like zero, large ones never like all. */
export const formatShare = (n: number, total: number) => {
  if (total === 0) return '–'
  const share = n / total
  const percent = (value: number) =>
    new Intl.NumberFormat(getLocale(), { style: 'percent', maximumFractionDigits: 1 }).format(value)
  if (n > 0 && share < 0.001) return `< ${percent(0.001)}`
  if (n < total && share > 0.999) return `> ${percent(0.999)}`
  return percent(share)
}

/** Without a fraction, for narrow cells. Tiny shares still do not look like zero. */
export const formatWholeShare = (n: number, total: number) => {
  if (total === 0) return '–'
  const percent = (value: number) =>
    new Intl.NumberFormat(getLocale(), { style: 'percent', maximumFractionDigits: 0 }).format(value)
  const share = n / total
  if (n > 0 && share < 0.01) return `< ${percent(0.01)}`
  if (n < total && share > 0.99) return `> ${percent(0.99)}`
  return percent(share)
}

export const formatDay = (secondsSince1970: number) =>
  new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium', timeZone: 'UTC' }).format(
    secondsSince1970 * 1000,
  )

/** A number for a message: `n` chooses between singular and plural, `count` is the text to show. */
export const counted = (n: number) => ({ n, count: formatCount(n) })
