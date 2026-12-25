import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { FIRST_ENTRIES } from '@/analysis/page-queries'
import { requiredKeys } from '@/analysis/selection'
import { noun, shareSentence, type Trait } from '@/analysis/share-sentence'
import { useLimit } from '@/analysis/use-limit'
import { keysQuery, type Selection, tagsQuery } from '@/api/queries'
import { valueLabel } from '@/filter/describe-filter'
import * as m from '@/paraglide/messages'
import { counted, formatCount } from '@/shared/format'
import { Segmented } from '@/shared/segmented'
import { useDebounced } from '@/shared/use-debounced'
import { Column, type Row } from './column'
import { usePinned } from './use-pinned'

type Props = {
  selection: Selection
  title: string
  /** Id of the selected row: a key, a tag as `key=value`, or `BARE`. */
  selected: string | undefined
  onPhone: boolean
  onKey: (key: string) => void
  /** Offers whole tags as well, and the objects that have nothing else. */
  asNextStep?: {
    tags: boolean
    onMode: (tags: boolean) => void
    onTag: (key: string, value: string) => void
    onBare: () => void
  }
}

export const BARE = 'bare'

/** The keys on the selected objects, or their most frequent tags. */
export const KeysColumn = ({ selection, title, selected, onPhone, onKey, asNextStep }: Props) => {
  const [text, setText] = useState('')
  const { limit, more } = useLimit(FIRST_ENTRIES)
  const showsTags = asNextStep?.tags ?? false
  const keys = useQuery(keysQuery(selection, { limit, text: useDebounced(text) }))
  const tags = useQuery({ ...tagsQuery(selection, { limit }), enabled: showsTags })
  const { data } = keys
  // Each list with its own total: the other one may still answer the previous question.
  const total = (showsTags ? tags.data?.total : data?.total) ?? 0
  const read = (count: number, trait: Trait, all = total) => [
    shareSentence({ selection, total: all, count, has: [trait] }),
  ]

  const required = requiredKeys(selection.filters)
  const listed = (data?.keys ?? [])
    .filter(({ key }) => !required.has(key))
    .map(({ key, count }) => ({ key, count }))
  const isKey = !showsTags && selected !== undefined && selected !== BARE
  const pinned = usePinned(
    selection,
    isKey ? { key: selected, kind: 'exists', values: [] } : undefined,
    !data || text !== '' || data.keys.some(({ key }) => key === selected),
  )
  if (isKey && pinned) listed.push({ key: selected, count: pinned })

  const rows: Row[] = showsTags
    ? (tags.data?.tags ?? []).map(({ key, value, count }) => ({
        id: `${key}=${value}`,
        label: (
          <>
            <span className="block truncate text-xs font-normal text-slate-600">{key}=</span>
            {valueLabel(value)}
          </>
        ),
        count,
        explanation: read(count, { key, kind: 'in', value }),
        onSelect: () => asNextStep?.onTag(key, value),
      }))
    : listed.map(({ key, count }) => ({
        id: key,
        label: key,
        count,
        explanation: read(count, { key, kind: 'exists' }),
        onSelect: () => onKey(key),
      }))
  if (
    asNextStep &&
    data?.no_other_key &&
    !keys.isPlaceholderData &&
    selection.filters.length > 0 &&
    text === ''
  ) {
    rows.push({
      id: BARE,
      label: m.no_other_tag(),
      count: data.no_other_key,
      explanation: read(data.no_other_key, { kind: 'bare' }, data.total),
      muted: true,
      onSelect: asNextStep.onBare,
    })
  }

  const hidden = data ? data.distinct - data.keys.length : 0
  return (
    <Column
      title={title}
      sub={
        selection.filters.length === 0
          ? m.on_all({ noun: noun(selection.types, 2) })
          : m.on_count({ count: formatCount(total), noun: noun(selection.types, total) })
      }
      onPhone={onPhone}
      pending={showsTags ? !tags.data : !data}
      controls={
        asNextStep && (
          <Segmented
            small
            label={m.next_step_label()}
            options={[
              { value: 'keys', label: m.keys() },
              { value: 'tags', label: m.tags() },
            ]}
            selected={showsTags ? 'tags' : 'keys'}
            onSelect={(mode) => asNextStep.onMode(mode === 'tags')}
          />
        )
      }
      {...(!showsTags && { search: { label: m.key_search(), text, onChange: setText } })}
      rows={rows}
      total={total}
      selected={selected}
      leadsOn
      stale={(showsTags && tags.isPlaceholderData) || keys.isPlaceholderData}
      error={keys.error ?? tags.error}
      more={
        showsTags
          ? tags.data?.tags.length === limit
            ? { label: m.more_tags(), onClick: more }
            : undefined
          : hidden > 0
            ? { label: m.more_keys(counted(hidden)), onClick: more }
            : undefined
      }
    />
  )
}
