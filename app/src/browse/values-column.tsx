import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { FIRST_ENTRIES } from '@/analysis/page-queries'
import { noun, shareSentence, type Trait, withinKeySentence } from '@/analysis/share-sentence'
import { useLimit } from '@/analysis/use-limit'
import { breakdownQuery, docsQuery, itemsQuery, type Selection } from '@/api/queries'
import { valueLabel } from '@/filter/describe-filter'
import { type Filter, formatFilter } from '@/filter/filter'
import { splitItems } from '@/filter/items'
import * as m from '@/paraglide/messages'
import { counted, formatCount } from '@/shared/format'
import { RichText } from '@/shared/rich-text'
import { Segmented } from '@/shared/segmented'
import { useDebounced } from '@/shared/use-debounced'
import { StatusBadge } from '@/wiki/status-badge'
import { isDiscouraged, wikiPage } from '@/wiki/wiki-page'
import { Column, type Row } from './column'
import { usePinned } from './use-pinned'

type Props = {
  selection: Selection
  by: string
  selected: Filter | undefined
  onPhone: boolean
  onSelect: (filter: Filter) => void
  leadsOn: boolean
  /** Count the items inside the values. Only offered where `onItems` is given. */
  items?: boolean
  onItems?: (items: boolean) => void
}

/** The values of one key on the selected objects. */
export const ValuesColumn = (props: Props) => {
  const { selection, by, selected, onPhone, onSelect, leadsOn, items = false, onItems } = props
  const [text, setText] = useState('')
  const { limit, more } = useLimit(FIRST_ENTRIES)
  const whole = useQuery({
    ...breakdownQuery(selection, { key: by, limit, text: useDebounced(text) }),
    enabled: !items,
  })
  const split = useQuery({ ...itemsQuery(selection, { key: by, limit }), enabled: items })
  const docs = useQuery(docsQuery(by)).data?.values
  const { data, error, isPlaceholderData } = items ? split : whole
  const found = items ? (split.data?.items ?? []) : (whole.data?.values ?? [])
  const value = selected?.key === by ? selected.values[0] : undefined
  const pinned = usePinned(
    selection,
    value === undefined ? undefined : selected,
    !data || text !== '' || found.some((entry) => entry.value === value),
  )
  const listed = value !== undefined && pinned ? [...found, { value, count: pinned }] : found

  const { total = 0, missing = 0, distinct = 0 } = data ?? {}
  const withKey = total - missing
  // Among all objects of the map a value is rare for a dull reason: most of them have other keys.
  const onlyWithKey = selection.filters.length === 0
  const read = (count: number, trait: Trait) => {
    const within = withinKeySentence(by, count, withKey)
    const sentence = shareSentence({ selection, total, count, has: [trait] })
    if (missing === 0 || trait.kind === 'missing') return [sentence]
    return onlyWithKey
      ? [
          shareSentence({
            selection,
            within: { key: by, kind: 'exists' },
            total: withKey,
            count,
            has: [trait],
          }),
        ]
      : [sentence, within]
  }

  const rows: Row[] = listed.map(({ value, count }) => {
    const filter: Filter = { key: by, kind: items ? 'item' : 'in', values: [value] }
    const entry = docs?.[value]
    const description = entry && wikiPage(entry)?.description
    return {
      id: formatFilter(filter),
      label: (
        <>
          {valueLabel(value)}{' '}
          {entry && isDiscouraged(entry) && (
            <span className="font-sans">
              <StatusBadge entry={entry} />
            </span>
          )}
        </>
      ),
      count,
      explanation: [
        ...read(count, { key: by, kind: items ? 'item' : 'in', value }),
        ...(description ? [description] : []),
      ],
      onSelect: () => onSelect(filter),
    }
  })
  if (!onlyWithKey && missing > 0 && text === '') {
    const filter: Filter = { key: by, kind: 'missing', values: [] }
    rows.push({
      id: formatFilter(filter),
      label: m.bucket_missing(),
      count: missing,
      explanation: read(missing, { key: by, kind: 'missing' }),
      muted: true,
      onSelect: () => onSelect(filter),
    })
  }

  const hasLists = items || listed.some(({ value }) => splitItems(value).length > 1)
  const hidden = distinct - listed.length
  return (
    <Column
      title={<RichText text={m.values_of({ key: by })} />}
      sub={
        onlyWithKey
          ? m.on_count_with_key({
              count: formatCount(withKey),
              noun: noun(selection.types, withKey),
            })
          : m.have_it({
              n: withKey,
              count: formatCount(withKey),
              total: formatCount(total),
              noun: noun(selection.types, total),
            })
      }
      onPhone={onPhone}
      pending={!data}
      controls={
        onItems &&
        hasLists && (
          <Segmented
            small
            label={m.items_label()}
            options={[
              { value: 'whole', label: m.items_whole() },
              { value: 'single', label: m.items_single() },
            ]}
            selected={items ? 'single' : 'whole'}
            onSelect={(mode) => onItems(mode === 'single')}
          />
        )
      }
      {...(!items && { search: { label: m.value_search(), text, onChange: setText } })}
      rows={rows}
      total={onlyWithKey ? withKey : total}
      selected={selected && formatFilter(selected)}
      leadsOn={leadsOn}
      stale={isPlaceholderData}
      error={error}
      more={hidden > 0 ? { label: m.more_values(counted(hidden)), onClick: more } : undefined}
    />
  )
}
