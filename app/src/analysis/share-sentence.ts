// Every share on the page as one sentence that names what 100 % is:
// "Of all 1,000 ways with the tag highway=residential, 20% (200) have the tag surface=asphalt."

import type { Selection } from '@/api/queries'
import type { Bucket } from '@/api/schemas'
import { type Filter, narrow } from '@/filter/filter'
import * as m from '@/paraglide/messages'
import { getLocale } from '@/paraglide/runtime'
import { formatCount, formatShare } from '@/shared/format'
import { bold } from '@/shared/rich-text'

/**
 * What a row, a column or a cell says about its objects. `rest` are the values not listed, `bare`
 * are the objects without another tag than those in the question.
 */
export type Trait = { kind: 'bare' } | { key: string; kind: 'rest' } | FilterTrait
/** A trait that is a condition too. */
export type FilterTrait =
  | { key: string; kind: 'exists' | 'missing' }
  | { key: string; kind: 'in' | 'item'; value: string }

export const bucketTrait = (key: string, bucket: Bucket): Trait => {
  switch (bucket.kind) {
    case 'value':
      return { key, kind: 'in', value: bucket.value }
    case 'other':
      return { key, kind: 'rest' }
    case 'missing':
      return { key, kind: 'missing' }
  }
}

/** What a condition says, if one word for it exists. */
export const filterTrait = ({ key, kind, values }: Filter): FilterTrait | undefined => {
  if (kind === 'exists' || kind === 'missing') return { key, kind }
  const value = values[0]
  const single = values.length === 1 && (kind === 'in' || kind === 'item')
  return single && value !== undefined ? { key, kind, value } : undefined
}

/** With more conditions than this, the sentence counts them instead of naming them. */
const NAMED_CONDITIONS = 3
const NAMED_VALUES = 3

const list = (parts: string[], type: 'conjunction' | 'disjunction' = 'conjunction') =>
  new Intl.ListFormat(getLocale(), { type }).format(parts)

const short = (text: string) => {
  const chars = Array.from(text)
  return chars.length > 60 ? `${chars.slice(0, 60).join('')}…` : text
}

const oneOf = (values: string[]) => {
  const named = values.slice(0, NAMED_VALUES).map((v) => (v === '' ? m.value_empty() : short(v)))
  const more = values.length - named.length
  return list(
    more > 0 ? [...named, m.values_more({ count: formatCount(more) })] : named,
    'disjunction',
  )
}

/** A condition as an attribute: "with the tag surface=asphalt". */
const withFilter = ({ key, kind, values }: Filter) => {
  const value = values[0] ?? ''
  switch (kind) {
    case 'exists':
      return m.with_key({ key })
    case 'missing':
      return m.without({ key })
    case 'in':
      if (values.length > 1) return m.with_one_of({ key, values: oneOf(values) })
      return value === '' ? m.with_empty({ key }) : m.with_tag({ tag: `${key}=${short(value)}` })
    case 'not-in':
      return m.with_none_of({ key, values: oneOf(values) })
    case 'contains':
      return m.with_text({ key, text: short(value) })
    case 'item':
      return m.with_item({ key, item: short(value) })
  }
}

/** A trait as an object of "have": "the tag surface=asphalt". */
const have = (trait: Trait) => {
  if (trait.kind === 'bare') return m.have_nothing_else()
  const { key } = trait
  switch (trait.kind) {
    case 'exists':
      return m.have_key({ key })
    case 'missing':
      return m.have_none({ key })
    case 'rest':
      return m.have_rest({ key })
    case 'in':
      return trait.value === ''
        ? m.have_empty({ key })
        : m.have_tag({ tag: `${key}=${short(trait.value)}` })
    case 'item':
      return m.have_item({ key, item: short(trait.value) })
  }
}

const nouns = { node: m.group_node, way: m.group_way, relation: m.group_relation }

/** "ways", in the form that follows a number after "of" or "on". */
export const noun = (types: Selection['types'], n: number) => {
  if (types.length === 1 || (types.length === 2 && n !== 1)) {
    return list(types.map((type) => nouns[type]({ n })))
  }
  return m.group_noun({ n })
}

/** The conditions of the selection and `trait`, without those that `trait` makes redundant. */
const conditions = (filters: Filter[], trait?: Trait) => {
  if (!trait || trait.kind === 'bare') return { rest: filters, own: [] }
  const { key, kind } = trait
  if (kind === 'rest') {
    const rest = filters.filter((filter) => filter.key !== key || filter.kind !== 'exists')
    return { rest, own: [m.with_rest({ key })] }
  }
  const added = { key, kind, values: 'value' in trait ? [trait.value] : [] }
  return { rest: narrow(filters, added).slice(0, -1), own: [withFilter(added)] }
}

/** "1,000 ways with the tag highway=residential": the selected objects, or those with `trait`. */
const group = ({ filters, types }: Selection, n: number, trait?: Trait) => {
  const { rest, own } = conditions(filters, trait)
  const named =
    rest.length > NAMED_CONDITIONS
      ? [m.with_conditions({ count: formatCount(rest.length) })]
      : rest.map(withFilter)
  const all = [...named, ...own]
  return m.group({
    objects: bold(`${formatCount(n)} ${noun(types, n)}`),
    which: all.length === 0 ? m.with_tags() : list(all),
  })
}

export const shareInWords = (n: number, total: number) => {
  const share = formatShare(n, total)
  if (share.startsWith('< ')) return m.share_less_than({ share: share.slice(2) })
  if (share.startsWith('> ')) return m.share_more_than({ share: share.slice(2) })
  return share
}

type Share = {
  selection: Selection
  /** The objects that are 100 %: all selected ones, or only those with this trait. */
  within?: Trait
  total: number
  count: number
  /** What the counted objects have. */
  has: Trait[]
}

export const shareSentence = ({ selection, within, total, count, has }: Share) => {
  if (total === 0) return m.no_objects()
  return m.share_sentence({
    n: total,
    group: group(selection, total, within),
    share: bold(shareInWords(count, total)),
    count: formatCount(count),
    what: list(has.map(have)),
  })
}

/** The same count, measured against the objects that have the key at all. */
export const withinKeySentence = (key: string, count: number, withKey: number) =>
  m.share_within_key({ key, count: formatCount(withKey), share: shareInWords(count, withKey) })

/** What the shares in a list are measured against. */
export const wholeSentence = (selection: Selection, total: number) =>
  m.share_of({ group: group(selection, total) })

export const tableSentence = (selection: Selection, total: number) =>
  m.table_of({ group: group(selection, total) })
