import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { twJoin } from 'tailwind-merge'
import { FIRST_ENTRIES } from '@/analysis/page-queries'
import { requiredKeys } from '@/analysis/selection'
import { noun, shareSentence } from '@/analysis/share-sentence'
import { useAnalysis } from '@/analysis/use-analysis'
import { keysQuery } from '@/api/queries'
import * as m from '@/paraglide/messages'
import { Bar } from '@/shared/bar'
import { cardClasses, inputClasses } from '@/shared/classes'
import { ErrorNote, Stale } from '@/shared/feedback'
import { formatShare } from '@/shared/format'
import { Hint, useHint } from '@/shared/hint'
import { ColumnsIcon, RowsIcon } from '@/shared/icons'
import { RichText } from '@/shared/rich-text'
import { useDebounced } from '@/shared/use-debounced'

type Props = {
  rows: string | undefined
  columns: string | undefined
  onRows: (key: string) => void
  onColumns: (key: string) => void
}

/** The keys to choose from, like the field list of a pivot table. */
export const Fields = ({ rows, columns, onRows, onColumns }: Props) => {
  const { selection } = useAnalysis()
  const [text, setText] = useState('')
  const hint = useHint<string>()
  const { data, error, isPlaceholderData } = useQuery(
    keysQuery(selection, { limit: FIRST_ENTRIES, text: useDebounced(text) }),
  )
  const required = requiredKeys(selection.filters)
  const keys = (data?.keys ?? []).filter(({ key }) => !required.has(key))
  const active = isPlaceholderData ? undefined : keys.find(({ key }) => key === hint.target)

  return (
    <section aria-labelledby="fields" className={twJoin(cardClasses, 'p-4 max-lg:order-last')}>
      <h2 id="fields" className="font-semibold">
        {m.fields_title()}
      </h2>
      <p className="mb-3 text-sm text-slate-600">
        {m.fields_text({ noun: noun(selection.types, 2) })}
      </p>
      <input
        type="search"
        aria-label={m.key_search()}
        placeholder={m.key_search()}
        value={text}
        onChange={(event) => setText(event.target.value)}
        className={twJoin('form-input', inputClasses)}
      />
      {error && <ErrorNote error={error} />}
      <Stale when={isPlaceholderData}>
        <ul className="mt-3 max-h-60 space-y-1 overflow-y-auto lg:max-h-none">
          {keys.map(({ key, count }) => (
            <li key={key} {...hint.on(key)} className="flex items-center gap-1">
              <span className="min-w-0 flex-1 pr-2 text-sm">
                <span className="flex justify-between gap-2">
                  <span
                    className={twJoin(
                      'truncate font-mono',
                      (key === rows || key === columns) && 'font-bold',
                    )}
                  >
                    {key}
                  </span>
                  <span className="text-slate-700 tabular-nums">
                    {formatShare(count, data?.total ?? 0)}
                  </span>
                </span>
                <Bar count={count} total={data?.total ?? 0} className="mt-1 h-1.5" />
              </span>
              <FieldButton
                describedBy={active?.key === key ? hint.id : undefined}
                label={m.as_rows({ key })}
                on={key === rows}
                onClick={() => onRows(key)}
              >
                <RowsIcon />
              </FieldButton>
              <FieldButton
                describedBy={active?.key === key ? hint.id : undefined}
                label={m.as_columns({ key })}
                on={key === columns}
                onClick={() => onColumns(key)}
              >
                <ColumnsIcon />
              </FieldButton>
            </li>
          ))}
        </ul>
        {data && keys.length === 0 && <p className="mt-3 text-slate-600">{m.nothing_found()}</p>}
      </Stale>
      {active && data && (
        <Hint id={hint.id} anchor={hint.anchor} close={hint.close}>
          <p>
            <RichText
              text={shareSentence({
                selection,
                total: data.total,
                count: active.count,
                has: [{ key: active.key, kind: 'exists' }],
              })}
            />
          </p>
        </Hint>
      )}
    </section>
  )
}

type ButtonProps = {
  describedBy: string | undefined
  label: string
  on: boolean
  onClick: () => void
  children: React.ReactNode
}

const FieldButton = ({ describedBy, label, on, onClick, children }: ButtonProps) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    aria-pressed={on}
    aria-describedby={describedBy}
    onClick={onClick}
    className={twJoin(
      'cursor-pointer rounded-md p-2 focus-visible:outline-2 focus-visible:outline-blue-600',
      on ? 'bg-blue-700 text-white' : 'text-slate-600 hover:bg-slate-100',
    )}
  >
    {children}
  </button>
)
