import { twJoin } from 'tailwind-merge'
import { formatCount, formatShare } from '@/shared/format'

export type BarRow = {
  id: string
  label: string
  count: number
  /** Not a value of its own, for example the objects without the key. */
  muted?: boolean
  action?: { title: string; run: () => void }
}

type Props = {
  caption: string
  labelHeading: string
  countHeading: string
  total: number
  rows: BarRow[]
}

/** Counts with their share of `total`, as a table with a bar in every row. */
export const BarTable = ({ caption, labelHeading, countHeading, total, rows }: Props) => (
  <table className="w-full table-fixed text-sm">
    <caption className="sr-only">{caption}</caption>
    <colgroup>
      <col />
      <col className="w-24" />
      <col className="w-18" />
    </colgroup>
    <thead className="sr-only">
      <tr>
        <th scope="col">{labelHeading}</th>
        <th scope="col">{countHeading}</th>
        <th scope="col">%</th>
      </tr>
    </thead>
    <tbody>
      {rows.map(({ id, label, count, muted, action }) => (
        <tr key={id} className="group hover:bg-zinc-50">
          <th scope="row" className="py-1 pr-3 text-left font-normal">
            {action ? (
              <button
                type="button"
                title={action.title}
                onClick={action.run}
                className={twJoin(
                  'block max-w-full cursor-pointer truncate rounded-sm text-left group-hover:underline focus-visible:outline-2 focus-visible:outline-blue-700',
                  muted ? 'text-zinc-600 italic' : 'font-mono text-blue-800',
                )}
              >
                {label}
              </button>
            ) : (
              <span className="block truncate text-zinc-600 italic">{label}</span>
            )}
            <span aria-hidden className="mt-1 block h-1.5 rounded-r-sm bg-zinc-100">
              <span
                className={twJoin(
                  'block h-full rounded-r-sm',
                  muted ? 'bg-zinc-400' : 'bg-blue-600',
                  count > 0 && 'min-w-0.5',
                )}
                style={{ width: `${total === 0 ? 0 : (100 * count) / total}%` }}
              />
            </span>
          </th>
          <td className="py-1 text-right align-top tabular-nums">{formatCount(count)}</td>
          <td className="py-1 pl-2 text-right align-top text-zinc-600 tabular-nums">
            {formatShare(count, total)}
          </td>
        </tr>
      ))}
    </tbody>
  </table>
)
