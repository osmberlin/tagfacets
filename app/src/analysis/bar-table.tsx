import { twJoin } from 'tailwind-merge'
import * as m from '@/paraglide/messages'
import { formatCount, formatShare } from '@/shared/format'
import { Hint, useHint } from '@/shared/hint'

export type BarRow = {
  id: string
  label: string
  count: number
  /** Paragraphs for the hint. The first one says in a full sentence what the share means. */
  explanation: string[]
  /** Not a value of its own, for example the objects without the key. */
  muted?: boolean
  badge?: React.ReactNode
  /** What the label means. Cut off in the row, complete in the hint. */
  description?: string
  action?: { title: string; run: () => void }
}

type Props = {
  caption: string
  labelHeading: string
  countHeading: string
  total: number
  rows: BarRow[]
  /** The numbers still belong to the previous question, so sentences about them would be wrong. */
  stale: boolean
}

/** Counts with their share of `total`, as a table with a bar in every row. */
export const BarTable = ({ caption, labelHeading, countHeading, total, rows, stale }: Props) => {
  const hint = useHint<string>()
  const active = stale ? undefined : rows.find(({ id }) => id === hint.target)

  return (
    <>
      <table className="w-full table-fixed text-sm">
        <caption className="sr-only">{caption}</caption>
        <colgroup>
          <col />
          <col className="w-20 sm:w-24" />
          <col className="w-15 sm:w-18" />
        </colgroup>
        <thead className="sr-only">
          <tr>
            <th scope="col">{labelHeading}</th>
            <th scope="col">{countHeading}</th>
            <th scope="col">%</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ id, label, count, muted, badge, description, action }) => (
            <tr key={id} {...hint.on(id)} className="group hover:bg-zinc-50">
              <th scope="row" className="py-1 pr-3 text-left font-normal">
                <span className="flex items-baseline gap-3">
                  {action ? (
                    <button
                      type="button"
                      aria-describedby={active?.id === id ? hint.id : undefined}
                      onClick={action.run}
                      className={twJoin(
                        badge || description ? 'max-w-3/5 shrink-0' : 'max-w-full',
                        'block cursor-pointer truncate rounded-sm text-left group-hover:underline focus-visible:outline-2 focus-visible:outline-blue-700',
                        muted ? 'text-zinc-600 italic' : 'font-mono text-blue-800',
                      )}
                    >
                      {label}
                    </button>
                  ) : (
                    <span className="block truncate text-zinc-600 italic">{label}</span>
                  )}
                  {(badge || description) && (
                    <span className="min-w-0 flex-1 truncate text-xs text-zinc-600">
                      {badge} {description}
                    </span>
                  )}
                </span>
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
      {active && (
        <Hint id={hint.id} anchor={hint.anchor} close={hint.close}>
          {active.explanation.map((sentence, at) => (
            <p key={sentence} className={at === 0 ? undefined : 'text-zinc-300'}>
              {sentence}
            </p>
          ))}
          {active.action && (
            <p className="text-xs text-zinc-300">{m.click_to({ action: active.action.title })}</p>
          )}
          {active.description && (
            <p className="mt-2 border-t border-zinc-700 pt-1.5 text-xs text-zinc-300">
              {active.description}
            </p>
          )}
        </Hint>
      )}
    </>
  )
}
