import { InformationCircleIcon } from '@heroicons/react/20/solid'
import { useId, useState } from 'react'
import { twJoin } from 'tailwind-merge'
import { shareInWords, shareSentence, type Trait } from '@/analysis/share-sentence'
import { useAnalysis } from '@/analysis/use-analysis'
import type { Selection } from '@/api/queries'
import { valueLabel } from '@/filter/describe-filter'
import { typesLabel } from '@/filter/type-label'
import * as m from '@/paraglide/messages'
import { Bar } from '@/shared/bar'
import { Button } from '@/shared/button'
import { useCellFocus } from '@/shared/cell-focus'
import { ErrorNote, Stale, Statement } from '@/shared/feedback'
import { formatCount, formatShare, formatWholeShare } from '@/shared/format'
import { heat } from '@/shared/heat'
import { bold, plain, RichText } from '@/shared/rich-text'
import { useKeyShares, useValueShares } from './use-shares'

export type Subject = {
  id: string
  label: React.ReactNode
  /** Short name above the values. */
  short: string
  selection: Selection
  /** The sentence about a share, starting with who it is about. */
  about: (sentence: string) => string
  /** "With highway=track it is 51.3%." */
  versus: (share: string) => string
}

const FIRST_KEYS = 12
const VALUES = 8

type Line = {
  id: string
  label: string
  trait: Trait
  counts: (number | undefined)[]
  muted?: boolean
}

type Props = {
  subjects: Subject[]
  /** Shades instead of bars: better for many columns. */
  shaded: boolean
}

/** Several selections side by side: which keys they have, and how the values of one key differ. */
export const Comparison = ({ subjects, shaded }: Props) => {
  const { search, adjust } = useAnalysis()
  const [limit, setLimit] = useState(FIRST_KEYS)
  const statementId = useId()
  const selections = subjects.map(({ selection }) => selection)
  const keys = useKeyShares(selections, limit)
  // The values of a key that every group fixes would only repeat the groups.
  const isFixed = selections.every(({ filters }) =>
    filters.some(
      ({ key, kind, values }) => key === search.by && kind === 'in' && values.length === 1,
    ),
  )
  const by = (isFixed ? undefined : search.by) ?? keys.rows[0]?.id
  const values = useValueShares(selections, by ?? '', VALUES)

  const keyLines: Line[] = keys.rows.map(({ id, counts }) => ({
    id: `key ${id}`,
    label: id,
    trait: { key: id, kind: 'exists' },
    counts,
  }))
  const bareLine: Line = {
    id: 'bare',
    label: m.no_other_tag(),
    trait: { kind: 'bare' },
    counts: keys.bare,
    muted: true,
  }
  const valueLines: Line[] =
    by === undefined
      ? []
      : [
          ...values.rows.map(({ id, counts }) => ({
            id: `value ${id}`,
            label: valueLabel(id),
            trait: { key: by, kind: 'in' as const, value: id },
            counts,
          })),
          ...(values.hasMore
            ? [
                {
                  id: 'other',
                  label: m.bucket_other(),
                  trait: { key: by, kind: 'rest' as const },
                  counts: values.others,
                  muted: true,
                },
              ]
            : []),
          {
            id: 'missing',
            label: m.bucket_missing(),
            trait: { key: by, kind: 'missing' },
            counts: values.missing,
            muted: true,
          },
        ]
  const lines = [...keyLines, bareLine, ...valueLines]

  const cellId = (line: Line, at: number) => `${at} ${line.id}`
  const shareOf = (line: Line, at: number) => (line.counts[at] ?? 0) / (keys.totals[at] || 1)
  const highest = (line: Line) => {
    const shares = subjects.map((_, at) => shareOf(line, at))
    return shares.indexOf(Math.max(...shares))
  }
  const first = keyLines[0]
  const focus = useCellFocus(first ? cellId(first, highest(first)) : '', (id) =>
    lines.some((line) => subjects.some((_, at) => cellId(line, at) === id)),
  )
  const error = keys.error ?? values.error
  if (error) return <ErrorNote error={error} />
  if (keys.pending) return <p className="text-slate-600">{m.loading()}</p>

  const read = () => {
    const at = Number(focus.active.split(' ')[0])
    const line = lines.find((other) => cellId(other, at) === focus.active)
    const subject = subjects[at]
    const count = line?.counts[at]
    if (!line || !subject || count === undefined) return ''
    const sentence = shareSentence({
      selection: subject.selection,
      total: keys.totals[at] ?? 0,
      count,
      has: [line.trait],
    })
    // The other end of the scale is the most telling comparison.
    const top = highest(line)
    const shares = subjects.map((_, i) => shareOf(line, i))
    const against = top === at ? shares.lastIndexOf(Math.min(...shares)) : top
    const other = subjects[against]
    const otherCount = line.counts[against]
    const otherTotal = keys.totals[against] ?? 0
    return other && against !== at && otherCount !== undefined && otherTotal > 0
      ? `${subject.about(sentence)} ${other.versus(bold(shareInWords(otherCount, otherTotal)))}`
      : subject.about(sentence)
  }

  const row = (line: Line, inShades: boolean) => {
    const top = highest(line)
    const isKey = line.trait.kind === 'exists'
    return (
      <tr key={line.id}>
        <th
          scope="row"
          className={twJoin(
            'sticky left-0 z-1 bg-white py-1 pr-3 text-left text-sm font-normal',
            line.muted && 'text-slate-600 italic',
          )}
        >
          {isKey ? (
            <button
              type="button"
              aria-pressed={line.label === by}
              title={m.show_values_of({ key: line.label })}
              onClick={() => adjust({ by: line.label })}
              className="max-w-full cursor-pointer truncate rounded-sm font-mono font-semibold hover:text-blue-700 hover:underline focus-visible:outline-2 focus-visible:outline-blue-600 aria-pressed:text-blue-700"
            >
              {line.label}
            </button>
          ) : (
            <span
              title={line.label}
              className={twJoin('block truncate', !line.muted && 'font-mono font-semibold')}
            >
              {line.label}
            </span>
          )}
        </th>
        {subjects.map((subject, at) => {
          const count = line.counts[at]
          const total = keys.totals[at] ?? 0
          const isTop = at === top && subjects.length > 1
          const share =
            count === undefined ? (
              '…'
            ) : (
              <>
                <span className="sm:hidden">{formatWholeShare(count, total)}</span>
                <span className="hidden sm:inline">{formatShare(count, total)}</span>
              </>
            )
          return (
            <td
              key={subject.id}
              {...focus.cell(cellId(line, at))}
              aria-describedby={focus.active === cellId(line, at) ? statementId : undefined}
              className={twJoin(
                'cursor-pointer text-sm tabular-nums focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-slate-900',
                isTop && 'font-bold',
                inShades &&
                  twJoin(
                    'h-9 px-2 text-right sm:px-3',
                    line.muted ? 'bg-slate-200 text-slate-900' : heat(count ?? 0, total),
                  ),
                focus.active === cellId(line, at) &&
                  'outline-2 -outline-offset-2 outline-slate-900 outline-solid',
              )}
            >
              {inShades ? (
                share
              ) : (
                <span className="flex h-8 items-center gap-1.5 px-1 sm:gap-3">
                  <span className="min-w-4 flex-1">
                    <Bar
                      count={count ?? 0}
                      total={total}
                      tone={line.muted ? 'muted' : isTop ? 'strong' : 'light'}
                      className="h-4"
                    />
                  </span>
                  <span className="text-right sm:w-14">{share}</span>
                </span>
              )}
            </td>
          )
        })}
      </tr>
    )
  }

  // The table scrolls sideways when its columns get too narrow to read.
  const widths = {
    '--narrow': `${7 + subjects.length * 5.5}rem`,
    '--wide': `${14 + subjects.length * 9}rem`,
  } as React.CSSProperties

  return (
    <Stale when={values.pending}>
      <Statement id={statementId} text={read()} className="mb-4 min-h-18 content-center" />
      <div className="overflow-x-auto pb-1">
        <table
          {...focus.table}
          className="w-full min-w-(--narrow) table-fixed border-separate border-spacing-x-1 border-spacing-y-0.5 sm:min-w-(--wide) sm:border-spacing-x-2"
          style={widths}
        >
          <caption className="sr-only">{m.compare_caption()}</caption>
          <colgroup>
            <col className="w-28 sm:w-56" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col" className="pr-3 pb-3 text-left align-bottom">
                <span className="block text-lg font-semibold">{m.compare_keys_title()}</span>
                <span className="hidden text-sm font-normal text-slate-600 sm:block">
                  {m.compare_keys_text()}
                </span>
              </th>
              {subjects.map(({ id, label, short, selection }, at) => (
                <th key={id} scope="col" className="pb-3 text-left align-bottom font-normal">
                  <span className="block rounded-lg bg-slate-100 p-2 sm:p-3.5">
                    <span className="hidden text-sm wrap-anywhere sm:block">{label}</span>
                    <span className="block truncate text-sm font-semibold sm:hidden">{short}</span>
                    <strong className="mt-1 block text-sm font-bold tracking-tight tabular-nums sm:text-2xl">
                      {formatCount(keys.totals[at] ?? 0)}
                    </strong>
                    <span className="text-sm text-slate-600">{typesLabel(selection.types)}</span>
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {keyLines.map((line) => row(line, shaded))}
            {row(bareLine, shaded)}
          </tbody>
          {keys.hasMore && (
            <tbody>
              <tr>
                <th colSpan={subjects.length + 1} className="pt-2 text-left">
                  <Button onClick={() => setLimit(limit * 2)}>{m.show_more_keys()}</Button>
                </th>
              </tr>
            </tbody>
          )}
          {by !== undefined && (
            <tbody>
              <tr>
                <th scope="colgroup" className="pt-7 pr-3 pb-2 text-left text-lg font-semibold">
                  <RichText text={m.values_of({ key: by })} />
                </th>
                {subjects.map(({ id, short }) => (
                  <th
                    key={id}
                    className="truncate pt-7 pb-2 pl-1 text-left align-bottom text-sm font-semibold"
                    title={short}
                  >
                    {short}
                  </th>
                ))}
              </tr>
              {valueLines.map((line) => row(line, false))}
            </tbody>
          )}
        </table>
      </div>
      <NoNote
        subjects={subjects}
        no={values.rows.find(({ id }) => id === 'no')?.counts}
        withKey={keys.totals.map((total, at) => total - (values.missing[at] ?? 0))}
        missing={values.missing}
      />
    </Stale>
  )
}

type NoNoteProps = {
  subjects: Subject[]
  no: (number | undefined)[] | undefined
  withKey: number[]
  missing: (number | undefined)[]
}

/** Keys with `no` as a value tempt to read a missing key as a "no". */
const NoNote = ({ subjects, no, withKey, missing }: NoNoteProps) => {
  if (!no || no.includes(undefined) || missing.includes(undefined)) return null
  if (missing.every((n) => n === 0)) return null
  const shares = subjects.map(
    ({ short }, at) => `${short} ${shareInWords(no[at] ?? 0, withKey[at] ?? 0)}`,
  )
  return (
    <p className="mt-4 flex gap-2.5 text-sm text-pretty text-slate-700">
      <InformationCircleIcon className="size-5 shrink-0 text-blue-700" />
      {plain(m.no_is_not_missing({ shares: shares.join(', ') }))}
    </p>
  )
}
