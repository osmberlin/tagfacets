import { useId, useState } from 'react'
import { twJoin } from 'tailwind-merge'
import { KeyList } from '@/analysis/key-list'
import { noun, shareInWords, shareSentence, type Trait } from '@/analysis/share-sentence'
import { useAnalysis } from '@/analysis/use-analysis'
import type { Dataset } from '@/api/schemas'
import { useValueShares } from '@/compare/use-shares'
import { valueLabel } from '@/filter/describe-filter'
import { FilterPopover } from '@/layout/heading'
import * as m from '@/paraglide/messages'
import { ErrorNote, Statement } from '@/shared/feedback'
import { formatDay, formatShare } from '@/shared/format'
import { bold } from '@/shared/rich-text'
import { Segmented } from '@/shared/segmented'
import { missingColor, otherColor, seriesColors } from './colors'

type Props = {
  /** At least two, oldest first. */
  states: (Dataset & { timestamp: number })[]
  by: string
  /** Keys to switch to with one click. */
  keys: string[]
}

type Band = {
  id: string
  label: string
  trait: Trait
  color: string
  counts: (number | undefined)[]
}

/** How the selected objects split by the values of a key, in every state of the data we have. */
export const StatesChart = ({ states, by, keys }: Props) => {
  const { selection, adjust } = useAnalysis()
  const statementId = useId()
  const selections = states.map(({ id }) => ({ ...selection, dataset: id }))
  const shares = useValueShares(selections, by, seriesColors.length)
  const [chosen, setChosen] = useState({ state: 0, band: 'missing' })

  const bands: Band[] = [
    ...shares.rows.map(({ id, counts }, at) => ({
      id: `value ${id}`,
      label: valueLabel(id),
      trait: { key: by, kind: 'in' as const, value: id },
      color: seriesColors[at] ?? otherColor,
      counts,
    })),
    ...(shares.hasMore
      ? [
          {
            id: 'other',
            label: m.bucket_other(),
            trait: { key: by, kind: 'rest' as const },
            color: otherColor,
            counts: shares.others,
          },
        ]
      : []),
    {
      id: 'missing',
      label: m.bucket_missing(),
      trait: { key: by, kind: 'missing' },
      color: missingColor,
      counts: shares.missing,
    },
  ]

  // Time runs to the right, so a long gap between two states looks long.
  const from = states[0]?.timestamp ?? 0
  const span = (states.at(-1)?.timestamp ?? 0) - from || 1
  const x = (state: number) => (100 * ((states[state]?.timestamp ?? 0) - from)) / span
  const shareOf = (band: Band, state: number) =>
    (band.counts[state] ?? 0) / (shares.totals[state] || 1)
  /** Where a band starts and ends in a state, from the top in percent. */
  const edges = (at: number, state: number) => {
    const top = bands.slice(0, at).reduce((sum, band) => sum + shareOf(band, state), 0)
    const band = bands[at]
    return { top: 100 * top, bottom: 100 * (top + (band ? shareOf(band, state) : 0)) }
  }
  const area = (at: number) => {
    const all = states.map((_, state) => ({ x: x(state), ...edges(at, state) }))
    const top = all.map((point) => `${point.x},${point.top}`)
    const bottom = all.toReversed().map((point) => `${point.x},${point.bottom}`)
    return [...top, ...bottom].join(' ')
  }

  const band = bands.find(({ id }) => id === chosen.band) ?? bands.at(-1)
  const read = () => {
    const state = states[chosen.state]
    const total = shares.totals[chosen.state] ?? 0
    const count = band?.counts[chosen.state]
    if (!state || !band || count === undefined) return ''
    const sentence = shareSentence({ selection, total, count, has: [band.trait] })
    const last = states.length - 1
    // Next to the latest state, the first one tells most, and the other way round.
    const other = chosen.state === last ? 0 : last
    const here = m.at_date({ date: formatDay(state.timestamp), sentence })
    const otherCount = band.counts[other]
    const otherTotal = shares.totals[other] ?? 0
    if (otherCount === undefined || otherTotal === 0) return here
    const share = shareInWords(otherCount, otherTotal)
    return `${here} ${m.at_other_date({
      date: formatDay(states[other]?.timestamp ?? 0),
      share: bold(share),
    })}`
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="states" className="text-lg font-semibold">
          {m.states_title()}
        </h2>
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
          {m.split_by()}
          <Segmented
            label={m.split_by()}
            options={keys.map((key) => ({ value: key, label: key }))}
            selected={by}
            onSelect={(key) => adjust({ by: key })}
          />
          <FilterPopover label={m.other_key()}>
            {(close) => (
              <KeyList
                selection={selection}
                onSelect={(key) => {
                  adjust({ by: key })
                  close()
                }}
              />
            )}
          </FilterPopover>
        </div>
      </div>
      {shares.error && <ErrorNote error={shares.error} />}
      {shares.pending ? (
        <p className="text-slate-600">{m.loading()}</p>
      ) : (
        <>
          <Statement id={statementId} text={read()} />
          <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_15rem]">
            <div>
              <div className="relative h-8">
                {states.map(({ id, timestamp }, at) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={at === chosen.state}
                    aria-describedby={statementId}
                    onClick={() => setChosen({ ...chosen, state: at })}
                    className={twJoin(
                      'absolute cursor-pointer rounded-sm py-1 text-sm whitespace-nowrap text-slate-700 hover:text-blue-700 focus-visible:outline-2 focus-visible:outline-blue-600 aria-pressed:font-bold aria-pressed:text-slate-900',
                      at === 0
                        ? ''
                        : at === states.length - 1
                          ? '-translate-x-full'
                          : '-translate-x-1/2',
                    )}
                    style={{ left: `${x(at)}%` }}
                  >
                    {formatDay(timestamp)}
                  </button>
                ))}
              </div>
              <div
                aria-hidden
                className="relative h-72"
                onPointerMove={(event) => {
                  const box = event.currentTarget.getBoundingClientRect()
                  const at = (100 * (event.clientX - box.left)) / box.width
                  const y = (100 * (event.clientY - box.top)) / box.height
                  const distances = states.map((_, state) => Math.abs(x(state) - at))
                  const state = distances.indexOf(Math.min(...distances))
                  const hit = bands.find((_, i) => y <= edges(i, state).bottom) ?? bands.at(-1)
                  if (hit) setChosen({ state, band: hit.id })
                }}
              >
                <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="size-full">
                  {bands.map(({ id, color }, at) => (
                    <polygon
                      key={id}
                      points={area(at)}
                      fill={color}
                      stroke="white"
                      strokeWidth="1.5"
                      vectorEffect="non-scaling-stroke"
                    />
                  ))}
                </svg>
                <span
                  className="pointer-events-none absolute inset-y-0 border-l border-dashed border-slate-900"
                  style={{ left: `min(${x(chosen.state)}%, calc(100% - 1px))` }}
                />
              </div>
              <p className="mt-2 text-sm text-slate-600">
                {m.states_note({ noun: noun(selection.types, 2), count: states.length })}
              </p>
            </div>
            <ul aria-label={by} className="self-center">
              {bands.map(({ id, label, color, counts }) => (
                <li key={id}>
                  <button
                    type="button"
                    aria-pressed={id === band?.id}
                    aria-describedby={statementId}
                    onClick={() => setChosen({ ...chosen, band: id })}
                    className="flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600 aria-pressed:bg-blue-100"
                  >
                    <span
                      className="size-3 shrink-0 ring-1 ring-slate-900/10"
                      style={{ background: color }}
                    />
                    <span
                      className={twJoin(
                        'min-w-0 flex-1 truncate',
                        id.startsWith('value')
                          ? 'font-mono font-semibold'
                          : 'text-slate-600 italic',
                      )}
                    >
                      {label}
                    </span>
                    <span className="tabular-nums">
                      {counts[chosen.state] === undefined
                        ? '…'
                        : formatShare(counts[chosen.state] ?? 0, shares.totals[chosen.state] ?? 0)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </>
  )
}
