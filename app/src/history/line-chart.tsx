import * as m from '@/paraglide/messages'
import { type Chronology, countIn } from '@/taginfo/monthly'

export type Line = { id: string; color: string; data: Chronology }

type Props = {
  lines: Line[]
  /** Every line up to the top, to compare their shapes instead of their sizes. */
  ownScale: boolean
  month: number | undefined
  onMonth: (month: number | undefined) => void
  monthLabel: (month: number) => string
}

const STEPS = [1, 2, 5, 10]

/** Counts over the months. The numbers for the month under the pointer belong into a list next to it. */
export const LineChart = ({ lines, ownScale, month, onMonth, monthLabel }: Props) => {
  const first = Math.min(...lines.map(({ data }) => data.first))
  const last = Math.max(...lines.map(({ data }) => data.first + data.counts.length - 1))
  const months = Array.from({ length: last - first + 1 }, (_, i) => first + i)
  const span = last - first || 1
  const x = (at: number) => (100 * (at - first)) / span
  const top = Math.max(...lines.flatMap(({ data }) => data.counts), 1)
  const topOf = ({ data }: Line) => (ownScale ? Math.max(...data.counts, 1) : top)

  // About five years on the axis, always the first of a year.
  const years = Math.floor(last / 12) - Math.ceil(first / 12)
  const step = STEPS.find((n) => years / n <= 5) ?? 10
  const ticks = months.filter((at) => at % 12 === 0 && (at / 12) % step === 0)

  const move = (by: number) => {
    const next = (month ?? last) + by
    onMonth(Math.min(last, Math.max(first, next)))
  }

  const point = (event: React.PointerEvent) => {
    const box = event.currentTarget.getBoundingClientRect()
    const at = Math.round(first + (span * (event.clientX - box.left)) / box.width)
    onMonth(Math.min(last, Math.max(first, at)))
  }

  return (
    <div>
      <div
        role="slider"
        tabIndex={0}
        aria-label={m.chart_month()}
        aria-valuemin={first}
        aria-valuemax={last}
        aria-valuenow={month ?? last}
        aria-valuetext={monthLabel(month ?? last)}
        className="relative h-72 cursor-crosshair touch-pan-y border-b border-slate-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600"
        onPointerDown={point}
        onPointerMove={point}
        onPointerLeave={(event) => {
          // A finger "leaves" when it lifts. The month then stays.
          if (event.pointerType !== 'touch') onMonth(undefined)
        }}
        onBlur={() => onMonth(undefined)}
        onKeyDown={(event) => {
          const steps: Record<string, number> = {
            ArrowLeft: -1,
            ArrowRight: 1,
            PageDown: -12,
            PageUp: 12,
            Home: first - last,
            End: last - first,
          }
          const by = steps[event.key]
          if (by === undefined) return
          event.preventDefault()
          move(by)
        }}
      >
        {[0, 25, 50, 75].map((y) => (
          <span
            key={y}
            aria-hidden
            className="absolute inset-x-0 border-t border-slate-200"
            style={{ top: `${y}%` }}
          />
        ))}
        <svg
          aria-hidden
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 size-full overflow-visible"
        >
          {lines.map((line) => (
            <polyline
              key={line.id}
              points={months
                .map((at) => `${x(at)},${100 - (100 * countIn(line.data, at)) / topOf(line)}`)
                .join(' ')}
              fill="none"
              stroke={line.color}
              strokeWidth="2.5"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
        {month !== undefined && (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 border-l border-slate-900"
            style={{ left: `${x(month)}%` }}
          >
            {lines.map((line) => (
              <span
                key={line.id}
                className="absolute -left-[5.5px] size-2.5 -translate-y-1/2 rounded-full ring-2 ring-white"
                style={{
                  background: line.color,
                  top: `${100 - (100 * countIn(line.data, month)) / topOf(line)}%`,
                }}
              />
            ))}
          </span>
        )}
      </div>
      <div aria-hidden className="relative mt-1 h-5 text-sm text-slate-600 tabular-nums">
        {ticks.map((at) => (
          <span key={at} className="absolute -translate-x-1/2" style={{ left: `${x(at)}%` }}>
            {at / 12}
          </span>
        ))}
      </div>
    </div>
  )
}
