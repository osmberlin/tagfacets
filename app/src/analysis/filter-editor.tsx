import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { breakdownQuery, type Selection } from '@/api/queries'
import { kindLabel, valueLabel } from '@/filter/describe-filter'
import { type Filter, type FilterKind, filterKinds } from '@/filter/filter'
import * as m from '@/paraglide/messages'
import { Button } from '@/shared/button'
import { formatCount } from '@/shared/format'
import { KeyList } from './key-list'

const inputClasses =
  'form-input block w-full rounded-md border-zinc-300 text-sm focus:border-blue-700 focus:ring-blue-700'

type AddProps = { selection: Selection; onAdd: (filter: Filter) => void }

/** First choose a key, then the condition on it. */
export const AddFilter = ({ selection, onAdd }: AddProps) => {
  const [key, setKey] = useState<string>()
  if (key === undefined) return <KeyList selection={selection} onSelect={setKey} />
  const initial: Filter = { key, kind: 'in', values: [] }
  return <FilterEditor initial={initial} selection={selection} onApply={onAdd} />
}

type EditorProps = {
  initial: Filter
  /** The question without this condition, for the counts next to the values. */
  selection: Selection
  onApply: (filter: Filter) => void
}

export const FilterEditor = ({ initial, selection, onApply }: EditorProps) => {
  const { key } = initial
  const [kind, setKind] = useState<FilterKind>(initial.kind)
  const [values, setValues] = useState(initial.values)
  const picksValues = kind === 'in' || kind === 'not-in'
  const writesText = kind === 'contains' || kind === 'item'
  const complete = picksValues ? values.length > 0 : !writesText || (values[0] ?? '').trim() !== ''

  const changeKind = (next: FilterKind) => {
    const lists = (k: FilterKind) => k === 'in' || k === 'not-in'
    setKind(next)
    if (lists(kind) !== lists(next)) setValues([])
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault()
        onApply({ key, kind, values: picksValues || writesText ? values : [] })
      }}
    >
      <h2 className="font-mono text-sm font-semibold break-all">{key}</h2>
      <select
        aria-label={m.filter_kind_label()}
        className="block w-full cursor-pointer form-select rounded-md border-zinc-300 text-sm focus:border-blue-700 focus:ring-blue-700"
        value={kind}
        onChange={(event) => {
          const next = filterKinds.find((k) => k === event.target.value)
          if (next) changeKind(next)
        }}
      >
        {filterKinds.map((option) => (
          <option key={option} value={option}>
            {kindLabel(option)}
          </option>
        ))}
      </select>
      {picksValues && (
        <ValuePicker filterKey={key} selection={selection} picked={values} onChange={setValues} />
      )}
      {writesText && (
        <>
          <input
            type="text"
            autoFocus
            aria-label={kindLabel(kind)}
            className={inputClasses}
            value={values[0] ?? ''}
            onChange={(event) => setValues([event.target.value])}
          />
          <p className="text-xs text-zinc-600">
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
  onChange: (values: string[]) => void
}

const ValuePicker = ({ filterKey, selection, picked, onChange }: PickerProps) => {
  const [text, setText] = useState('')
  const { data, error } = useQuery(breakdownQuery(selection, { key: filterKey, limit: 50, text }))
  const found = (data?.values ?? []).filter(({ value }) => !picked.includes(value))
  const options = [...picked.map((value) => ({ value, count: undefined })), ...found]

  return (
    <>
      <input
        type="search"
        autoFocus
        aria-label={m.value_search()}
        placeholder={m.value_search()}
        className={inputClasses}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {error && <p className="text-sm text-red-700">{error.message}</p>}
      <ul className="max-h-64 overflow-y-auto">
        {options.map(({ value, count }) => (
          <li key={value}>
            <label className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-sm hover:bg-zinc-50">
              <input
                type="checkbox"
                className="form-checkbox rounded-sm border-zinc-400 text-blue-700 focus:ring-blue-700"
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
                <span className="text-zinc-600 tabular-nums">{formatCount(count)}</span>
              )}
            </label>
          </li>
        ))}
        {data && options.length === 0 && (
          <li className="py-2 text-sm text-zinc-600">{m.nothing_found()}</li>
        )}
      </ul>
    </>
  )
}
