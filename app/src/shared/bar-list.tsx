import { twJoin } from 'tailwind-merge'
import { Bar, type Tone } from './bar'
import { formatShare } from './format'

type Row = { label: string; count: number; total: number; tone?: Tone; isTag?: boolean }

/** A short list of shares without interaction: names on the left, bars, numbers on the right. */
export const BarList = ({ rows }: { rows: Row[] }) => (
  <dl className="grid grid-cols-[minmax(0,7.5rem)_1fr_auto] items-center gap-x-3 gap-y-1.5 text-sm">
    {rows.map(({ label, count, total, tone = 'normal', isTag = tone !== 'muted' }) => (
      <div key={label} className="contents">
        <dt
          title={label}
          className={twJoin('truncate', isTag ? 'font-mono' : 'text-slate-600 italic')}
        >
          {label}
        </dt>
        <Bar count={count} total={total} tone={tone} className="h-2.5" />
        <dd className="text-right tabular-nums">{formatShare(count, total)}</dd>
      </div>
    ))}
  </dl>
)
