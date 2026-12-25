import { ChevronRightIcon, MagnifyingGlassIcon } from '@heroicons/react/20/solid'
import { useState } from 'react'
import { twJoin } from 'tailwind-merge'
import * as m from '@/paraglide/messages'
import { Bar } from '@/shared/bar'
import { Button } from '@/shared/button'
import { inputClasses } from '@/shared/classes'
import { ErrorNote, Stale } from '@/shared/feedback'
import { formatCount, formatShare } from '@/shared/format'
import { Hint, useHint } from '@/shared/hint'
import { RichText } from '@/shared/rich-text'

export type Row = {
  id: string
  label: React.ReactNode
  count: number
  /** Paragraphs for the hint. The first one says in a full sentence what the share means. */
  explanation: string[]
  /** Not a value of its own, for example the objects without the key. */
  muted?: boolean
  onSelect?: () => void
}

type Props = {
  title: React.ReactNode
  /** What is 100 % in this column. */
  sub: string
  /** Phones show one column at a time. */
  onPhone: boolean
  /** Before the first answer. */
  pending: boolean
  controls?: React.ReactNode
  /** Search inside the column. */
  search?: { label: string; text: string; onChange: (text: string) => void }
  rows: Row[]
  total: number
  selected: string | undefined
  /** Whether a click opens the next column. */
  leadsOn: boolean
  stale: boolean
  error: Error | null
  /** Entries that are not in the list, and the way to see them. */
  more: { label: string; onClick: (() => void) | undefined } | undefined
}

/** One step of browsing: a list of shares to choose from. */
export const Column = (props: Props) => {
  const {
    title,
    sub,
    onPhone,
    pending,
    controls,
    search,
    rows,
    total,
    selected,
    leadsOn,
    stale,
    error,
  } = props
  const [searching, setSearching] = useState(false)
  const hint = useHint<string>()
  const active = stale ? undefined : rows.find(({ id }) => id === hint.target)

  return (
    <section
      className={twJoin(
        'min-w-0 border-slate-200 p-3 lg:block lg:border-r',
        onPhone ? 'block' : 'hidden',
      )}
    >
      <div className="flex items-start justify-between pl-3">
        <div className="min-w-0">
          <h2 data-column tabIndex={-1} className="font-semibold wrap-anywhere focus:outline-none">
            {title}
          </h2>
          <p className="text-sm text-slate-600">{pending ? '\u00a0' : sub}</p>
        </div>
        {search && (
          <button
            type="button"
            aria-label={search.label}
            aria-expanded={searching}
            onClick={() => {
              if (searching) search.onChange('')
              setSearching(!searching)
            }}
            className="cursor-pointer rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            <MagnifyingGlassIcon className="size-4" />
          </button>
        )}
      </div>
      <div className="mt-2 space-y-2 pl-3 empty:hidden">
        {search && searching && (
          <input
            type="search"
            autoFocus
            aria-label={search.label}
            placeholder={search.label}
            value={search.text}
            onChange={(event) => search.onChange(event.target.value)}
            className={twJoin('form-input', inputClasses)}
          />
        )}
        {controls}
      </div>
      {error && <ErrorNote error={error} />}
      <Stale when={stale}>
        <ul className="mt-1.5">
          {rows.map(({ id, label, count, muted, onSelect }) => {
            const isSelected = id === selected
            return (
              <li key={id}>
                <button
                  type="button"
                  aria-current={isSelected || undefined}
                  aria-describedby={active?.id === id ? hint.id : undefined}
                  disabled={!onSelect}
                  onClick={() => {
                    hint.close()
                    onSelect?.()
                  }}
                  {...hint.on(id)}
                  className={twJoin(
                    'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm not-disabled:cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600',
                    isSelected ? 'bg-blue-100' : 'not-disabled:hover:bg-slate-100',
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex justify-between gap-2.5">
                      <span
                        className={twJoin(
                          'min-w-0 truncate',
                          muted ? 'text-slate-600 italic' : 'font-mono',
                          isSelected && 'font-bold',
                        )}
                      >
                        {label}
                      </span>
                      <span className="whitespace-nowrap text-slate-700 tabular-nums">
                        {formatShare(count, total)}
                      </span>
                    </span>
                    <Bar
                      count={count}
                      total={total}
                      tone={muted ? 'muted' : isSelected ? 'strong' : 'normal'}
                      className="mt-1 h-1.5"
                    />
                  </span>
                  <ChevronRightIcon
                    className={twJoin(
                      'size-4 shrink-0',
                      leadsOn && onSelect ? '' : 'lg:invisible',
                      isSelected ? 'text-blue-700' : 'text-slate-400',
                    )}
                  />
                </button>
              </li>
            )
          })}
        </ul>
        {!error && rows.length === 0 && (
          <p className="px-3 text-slate-600">{pending ? m.loading() : m.nothing_found()}</p>
        )}
        {props.more && (
          <div className="mt-2 pl-3">
            {props.more.onClick ? (
              <Button onClick={props.more.onClick}>{props.more.label}</Button>
            ) : (
              <p className="text-sm text-slate-600">
                {m.list_ends({ count: formatCount(rows.length) })}
              </p>
            )}
          </div>
        )}
      </Stale>
      {active && (
        <Hint id={hint.id} anchor={hint.anchor} close={hint.close}>
          {active.explanation.map((sentence, at) => (
            <p key={sentence} className={at === 0 ? undefined : 'text-slate-300'}>
              <RichText text={sentence} />
            </p>
          ))}
        </Hint>
      )}
    </section>
  )
}
