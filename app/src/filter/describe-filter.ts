import * as m from '@/paraglide/messages'
import type { Filter, FilterKind } from './filter'

/** The condition in words, without the key. */
export const kindLabel = (kind: FilterKind) => {
  switch (kind) {
    case 'exists':
      return m.filter_exists()
    case 'missing':
      return m.filter_missing()
    case 'in':
      return m.filter_in()
    case 'not-in':
      return m.filter_not_in()
    case 'contains':
      return m.filter_contains()
    case 'item':
      return m.filter_item()
  }
}

/** An empty value is legal in OSM, but invisible. */
export const valueLabel = (value: string) => (value === '' ? m.value_empty() : value)

export const valuesLabel = ({ values }: Filter) => {
  const shown = values.slice(0, 3).map(valueLabel).join(', ')
  const more = values.length - 3
  return more > 0 ? m.values_and_more({ shown, more }) : shown
}

/** One condition as a short name: `highway=track`, `without surface`. */
export const filterLabel = (filter: Filter) => {
  const { key, kind, values } = filter
  if (kind === 'exists') return key
  if (kind === 'missing') return m.without_key({ key })
  if (kind === 'in' && values.length === 1) return `${key}=${valueLabel(values[0] ?? '')}`
  return `${key} ${kindLabel(kind)} ${valuesLabel(filter)}`
}

export const filtersLabel = (filters: Filter[]) => filters.map(filterLabel).join(' + ')
