import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { twJoin } from 'tailwind-merge'
import { breakdownQuery, type Selection } from '@/api/queries'
import { kindLabel, valueLabel } from '@/filter/describe-filter'
import {
  type Filter,
  type FilterKind,
  filterKinds,
  formatFilter,
  mainFilterOn,
  parseFilter,
} from '@/filter/filter'
import * as m from '@/paraglide/messages'
import { Button } from '@/shared/button'
import { checkboxClasses, inputClasses } from '@/shared/classes'
import { formatCount } from '@/shared/format'
import { KeyList } from './key-list'

type AddProps = {
  selection: Selection
  /** `replaced` is the position of the condition that the new one stands for. */
  onApply: (filter: Filter, replaced?: number) => void
  /** Conditions to choose from, if not all make sense. */
  kinds?: readonly FilterKind[]
}

/** First choose a key, then the condition on it. Continues a condition the key already has. */
export const AddFilter = ({ selection, onApply, kinds }: AddProps) => {
  const [key, setKey] = useState<string>()
  if (key === undefined) return <KeyList selection={selection} onSelect={setKey} />
  const at = mainFilterOn(selection.filters, key)
  const existing = selection.filters[at]
  if (!existing) {
    const initial: Filter = { key, kind: 'in', values: [] }
    return (
      <FilterEditor
        initial={initial}
        selection={selection}
        onApply={onApply}
        {...(kinds && { kinds })}
      />
    )
  }
  const others = { ...selection, filters: selection.filters.filter((_, i) => i !== at) }
  return (
    <FilterEditor initial={existing} selection={others} onApply={(filter) => onApply(filter, at)} />
  )
}

type EditorProps = {
  initial: Filter
  /** The question without this condition, for the counts next to the values. */
  selection: Selection
  onApply: (filter: Filter) => void
  kinds?: readonly FilterKind[]
}

export const FilterEditor = (props: EditorProps) => {
  const { initial, selection, onApply, kinds = filterKinds } = props
  const { key } = initial
  const [kind, setKind] = useState<FilterKind>(initial.kind)
  const [values, setValues] = useState(initial.values)
  // Not after a change of kind: that would pull the focus out of the select.
  const [focusField, setFocusField] = useState(true)
  const picksValues = kind === 'in' || kind === 'not-in'
  const writesText = kind === 'contains' || kind === 'item'
  const edited: Filter = { key, kind, values: picksValues || writesText ? values : [] }
  const complete = picksValues ? values.length > 0 : parseFilter(formatFilter(edited)) !== undefined

  const changeKind = (next: FilterKind) => {
    const lists = (k: FilterKind) => k === 'in' || k === 'not-in'
    setKind(next)
    setFocusField(false)
    if (lists(kind) !== lists(next)) setValues([])
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault()
        onApply(edited)
      }}
    >
      <h2 className="font-mono text-sm font-semibold break-all">{key}</h2>
      <select
        aria-label={m.filter_kind_label()}
        className={twJoin('cursor-pointer form-select', inputClasses)}
        value={kind}
        onChange={(event) => {
          const next = filterKinds.find((k) => k === event.target.value)
          if (next) changeKind(next)
        }}
      >
        {kinds.map((option) => (
          <option key={option} value={option}>
            {kindLabel(option)}
          </option>
        ))}
      </select>
      {picksValues && (
        <ValuePicker
          filterKey={key}
          selection={selection}
          picked={values}
          onChange={setValues}
          autoFocus={focusField}
        />
      )}
      {writesText && (
        <>
          <input
            type="text"
            autoFocus={focusField}
            aria-label={kindLabel(kind)}
            className={twJoin('form-input', inputClasses)}
            value={values[0] ?? ''}
            onChange={(event) => setValues([event.target.value])}
          />
          <p className="text-xs text-slate-600">
            {kind === 'item' ? m.filter_item_hint() : m.filter_contains_hint()}
          </p>
        </>
      )}
      <Button type="submit" look="solid" disabled={!complete}>
        {m.filter_apply()}
      </Button>
    </form>
  )
}

type PickerProps = {
  filterKey: string
  selection: Selection
  picked: string[]
  onChange: React.Dispatch<React.SetStateAction<string[]>>
  autoFocus: boolean
}

const ValuePicker = ({ filterKey, selection, picked, onChange, autoFocus }: PickerProps) => {
  const [text, setText] = useState('')
  const queryClient = useQueryClient()
  const query = breakdownQuery(selection, { key: filterKey, limit: 50, text })
  const { data, error, isPlaceholderData } = useQuery(query)
  const found = (data?.values ?? []).filter(({ value }) => !picked.includes(value))
  const options = [...picked.map((value) => ({ value, count: undefined })), ...found]

  /** Pick the best match for the text, also when its answer is still on the way. */
  const pickFirst = async () => {
    const { values } = await queryClient.fetchQuery(query)
    const best = values[0]?.value
    if (best !== undefined) onChange((now) => (now.includes(best) ? now : [...now, best]))
    setText('')
  }

  return (
    <>
      <input
        type="search"
        autoFocus={autoFocus}
        aria-label={m.value_search()}
        placeholder={m.value_search()}
        className={twJoin('form-input', inputClasses)}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          // With an empty field, Return applies the condition.
          if (event.key !== 'Enter' || text === '') return
          event.preventDefault()
          void pickFirst()
        }}
      />
      {error && <p className="text-sm text-red-700">{error.message}</p>}
      <ul className={twJoin('max-h-64 overflow-y-auto', isPlaceholderData && 'opacity-50')}>
        {options.map(({ value, count }) => (
          <li key={value}>
            <label className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-sm hover:bg-slate-50">
              <input
                type="checkbox"
                className={checkboxClasses}
                checked={picked.includes(value)}
                onChange={() =>
                  onChange(
                    picked.includes(value)
                      ? picked.filter((other) => other !== value)
                      : [...picked, value],
                  )
                }
              />
              <span className="min-w-0 flex-1 truncate font-mono" title={value}>
                {valueLabel(value)}
              </span>
              {count !== undefined && (
                <span className="text-slate-600 tabular-nums">{formatCount(count)}</span>
              )}
            </label>
          </li>
        ))}
        {data && options.length === 0 && (
          <li className="py-2 text-sm text-slate-600">{m.nothing_found()}</li>
        )}
      </ul>
    </>
  )
}
