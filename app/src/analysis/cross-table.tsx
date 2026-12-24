import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { twJoin } from 'tailwind-merge'
import { matrixQuery, type Selection } from '@/api/queries'
import type { Bucket } from '@/api/schemas'
import { valueLabel } from '@/filter/describe-filter'
import * as m from '@/paraglide/messages'
import { counted, formatCount, formatShare } from '@/shared/format'
import { Segmented } from '@/shared/segmented'
import { cellModes } from './analysis-search'
import { ErrorNote, Stale } from './panel'
import { useAnalysis } from './use-analysis'

// One hue, light to dark, by share. Text switches to white where the background gets dark.
const shades = [
  { from: 0.8, classes: 'bg-blue-800 text-white' },
  { from: 0.6, classes: 'bg-blue-700 text-white' },
  { from: 0.4, classes: 'bg-blue-600 text-white' },
  { from: 0.2, classes: 'bg-blue-300 text-zinc-900' },
  { from: 0.1, classes: 'bg-blue-200 text-zinc-900' },
  { from: 0.02, classes: 'bg-blue-100 text-zinc-900' },
  { from: 0, classes: 'bg-white text-zinc-700' },
]
const shade = (share: number) => shades.find(({ from }) => share >= from)?.classes

const bucketLabel = (bucket: Bucket) => {
  switch (bucket.kind) {
    case 'value':
      return valueLabel(bucket.value)
    case 'other':
      return m.bucket_other()
    case 'missing':
      return m.bucket_missing()
  }
}

/** What the objects of a bucket have, to follow "… objects have". */
const bucketPhrase = (key: string, bucket: Bucket) => {
  if (bucket.kind === 'missing') return m.has_no_key({ key })
  if (bucket.kind === 'other') return m.has_other_value({ key })
  return bucket.value === '' ? m.has_empty_value({ key }) : `${key}=${bucket.value}`
}

type Props = { selection: Selection; rowKey: string; columnKey: string }

export const CrossTable = ({ selection, rowKey, columnKey }: Props) => {
  const { search, update } = useAnalysis()
  const [active, setActive] = useState<{ row: number; column: number }>()
  const options = { row_key: rowKey, column_key: columnKey, rows: 12, columns: 8 }
  const { data, error, isPlaceholderData } = useQuery(matrixQuery(selection, options))
  if (error) return <ErrorNote error={error} />
  if (!data) return null

  const mode = search.cells ?? 'count'
  const rows = data.rows
    .map((bucket, at) => ({ bucket, at }))
    .filter(({ bucket }) => bucket.count > 0)
  const columns = data.columns
    .map((bucket, at) => ({ bucket, at }))
    .filter(({ bucket }) => bucket.count > 0)
  const cell = (row: number, column: number) => data.cells[row]?.[column] ?? 0
  const activeRow = active && data.rows[active.row]
  const activeColumn = active && data.columns[active.column]

  return (
    <Stale when={isPlaceholderData}>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Segmented
          label={m.cells_label()}
          options={[
            { value: cellModes[0], label: m.cells_count() },
            { value: cellModes[1], label: m.cells_row() },
            { value: cellModes[2], label: m.cells_column() },
          ]}
          selected={[mode]}
          onToggle={(cells) => update({ cells: cells === 'count' ? undefined : cells })}
        />
        <p aria-live="polite" className="min-h-10 flex-1 basis-64 text-sm text-zinc-700">
          {active && activeRow && activeColumn
            ? m.cell_sentence({
                ...counted(cell(active.row, active.column)),
                row: bucketPhrase(rowKey, activeRow),
                column: bucketPhrase(columnKey, activeColumn),
                rowShare: formatShare(cell(active.row, active.column), activeRow.count),
                columnShare: formatShare(cell(active.row, active.column), activeColumn.count),
              })
            : mode === 'column'
              ? m.cell_hint_column({ row: rowKey, column: columnKey })
              : m.cell_hint_row({ row: rowKey, column: columnKey })}
        </p>
      </div>
      <div className="overflow-x-auto">
        <table
          className="border-separate border-spacing-0.5 text-sm"
          onMouseLeave={() => setActive(undefined)}
        >
          <caption className="sr-only">
            {m.cross_caption({ row: rowKey, column: columnKey })}
          </caption>
          <thead>
            <tr>
              <th scope="col" className="text-left text-xs font-medium text-zinc-600">
                {rowKey} ↓ {columnKey} →
              </th>
              {columns.map(({ bucket, at }) => (
                <th
                  key={at}
                  scope="col"
                  title={bucketLabel(bucket)}
                  className={twJoin(
                    'max-w-28 truncate px-2 py-1 text-right font-medium',
                    bucket.kind === 'value' ? 'font-mono' : 'text-zinc-600 italic',
                  )}
                >
                  {bucketLabel(bucket)}
                </th>
              ))}
              <th scope="col" className="px-2 text-right font-medium text-zinc-600">
                {m.sum()}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ bucket: row, at: rowAt }) => (
              <tr key={rowAt}>
                <th
                  scope="row"
                  title={bucketLabel(row)}
                  className={twJoin(
                    'sticky left-0 max-w-32 truncate bg-white py-1 pr-2 text-left font-medium sm:max-w-44',
                    row.kind === 'value' ? 'font-mono' : 'text-zinc-600 italic',
                  )}
                >
                  {bucketLabel(row)}
                </th>
                {columns.map(({ bucket: column, at }) => {
                  const count = cell(rowAt, at)
                  const base = mode === 'column' ? column.count : row.count
                  return (
                    <td
                      key={at}
                      onPointerEnter={() => setActive({ row: rowAt, column: at })}
                      className={twJoin(
                        'min-w-16 rounded-sm px-2 py-1 text-right whitespace-nowrap tabular-nums hover:outline-2 hover:outline-zinc-900',
                        count === 0 ? 'text-zinc-500' : shade(count / base),
                      )}
                    >
                      {mode === 'count' ? formatCount(count) : formatShare(count, base)}
                    </td>
                  )
                })}
                <td className="px-2 text-right text-zinc-600 tabular-nums">
                  {formatCount(row.count)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" className="py-1 text-left font-medium text-zinc-600">
                {m.sum()}
              </th>
              {columns.map(({ bucket, at }) => (
                <td key={at} className="px-2 text-right text-zinc-600 tabular-nums">
                  {formatCount(bucket.count)}
                </td>
              ))}
              <td className="px-2 text-right font-medium tabular-nums">
                {formatCount(data.total)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </Stale>
  )
}
