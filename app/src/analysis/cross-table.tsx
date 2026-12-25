import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { twJoin } from 'tailwind-merge'
import { matrixQuery, type Selection } from '@/api/queries'
import type { Bucket } from '@/api/schemas'
import { valueLabel } from '@/filter/describe-filter'
import * as m from '@/paraglide/messages'
import { formatCount, formatShare } from '@/shared/format'
import { Hint, useHint } from '@/shared/hint'
import { Segmented } from '@/shared/segmented'
import { cellModes } from './analysis-search'
import { TABLE_SIZE } from './page-queries'
import { ErrorNote, Stale } from './panel'
import { bucketTrait, shareSentence, tableSentence } from './share-sentence'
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

const cellFocus = 'outline-zinc-900 hover:outline-2 focus-visible:outline-2'
const sumClasses = twJoin('rounded-sm px-2 text-right text-zinc-700 tabular-nums', cellFocus)
/** Marks what is 100 % for the cell in focus. */
const baseClasses = 'bg-amber-100'

const explainMode = (mode: (typeof cellModes)[number]) => {
  switch (mode) {
    case 'count':
      return m.cells_explain_count()
    case 'row':
      return m.cells_explain_row()
    case 'column':
      return m.cells_explain_column()
  }
}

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

/** A cell of the table. Without `row` or `column` it is a sum. */
type Cell = { row?: number; column?: number }
const cellId = ({ row, column }: Cell) => `${row ?? 'sum'}:${column ?? 'sum'}`

const arrows: Record<string, { x: number; y: number }> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
}

const moveFocus = (event: React.KeyboardEvent<HTMLTableElement>) => {
  const step = arrows[event.key]
  if (!step || !(event.target instanceof HTMLTableCellElement)) return
  event.preventDefault()
  const row = event.target.closest('tr')
  if (!row) return
  const next =
    event.currentTarget.rows[row.rowIndex + step.y]?.cells[event.target.cellIndex + step.x]
  // Only cells with a number take part, not the headings.
  if (next?.tagName === 'TD') next.focus()
}

type Props = { selection: Selection; rowKey: string; columnKey: string }

export const CrossTable = ({ selection, rowKey, columnKey }: Props) => {
  const { search, update } = useAnalysis()
  const hint = useHint<Cell>()
  const [focused, setFocused] = useState('')
  const options = { row_key: rowKey, column_key: columnKey, ...TABLE_SIZE }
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
  const countAt = (row: number, column: number) => data.cells[row]?.[column] ?? 0

  /** What the number in a cell says, in the current mode. */
  const read = (cell: Cell) => {
    const row = cell.row === undefined ? undefined : data.rows[cell.row]
    const column = cell.column === undefined ? undefined : data.columns[cell.column]
    const inRow = row && bucketTrait(rowKey, row)
    const inColumn = column && bucketTrait(columnKey, column)
    const ofAll = { selection, total: data.total }

    if (row && inRow && column && inColumn) {
      const count = countAt(cell.row ?? 0, cell.column ?? 0)
      switch (mode) {
        case 'count':
          return shareSentence({ ...ofAll, count, has: [inRow, inColumn] })
        case 'row':
          return shareSentence({
            selection,
            within: inRow,
            total: row.count,
            count,
            has: [inColumn],
          })
        case 'column':
          return shareSentence({
            selection,
            within: inColumn,
            total: column.count,
            count,
            has: [inRow],
          })
      }
    }
    if (row && inRow) {
      const sentence = shareSentence({ ...ofAll, count: row.count, has: [inRow] })
      return mode === 'row'
        ? `${sentence} ${m.is_whole_row({ count: formatCount(row.count) })}`
        : sentence
    }
    if (column && inColumn) {
      const sentence = shareSentence({ ...ofAll, count: column.count, has: [inColumn] })
      return mode === 'column'
        ? `${sentence} ${m.is_whole_column({ count: formatCount(column.count) })}`
        : sentence
    }
    return tableSentence(selection, data.total)
  }

  const active = isPlaceholderData ? undefined : hint.target
  const baseRow = mode === 'row' ? active?.row : undefined
  const baseColumn = mode === 'column' ? active?.column : undefined

  const cells = rows.flatMap(({ bucket: row, at: rowAt }) =>
    columns.map(({ bucket: column, at }) => ({
      row: rowAt,
      column: at,
      count: countAt(rowAt, at),
      named: row.kind === 'value' && column.kind === 'value',
    })),
  )
  // The most frequent pair of values is the easiest one to picture.
  const example = cells.toSorted(
    (a, b) => Number(b.named && b.count > 0) - Number(a.named && a.count > 0) || b.count - a.count,
  )[0]

  // One cell takes part in the tab order, the arrow keys move on from there.
  const known =
    focused === cellId({}) ||
    rows.some(({ at }) => focused === cellId({ row: at })) ||
    columns.some(({ at }) => focused === cellId({ column: at })) ||
    cells.some((cell) => focused === cellId(cell))
  const tabStop = known ? focused : cellId(cells[0] ?? {})
  const cellProps = (cell: Cell) => {
    const id = cellId(cell)
    return {
      ...hint.on(cell),
      onFocus: (event: React.FocusEvent) => {
        setFocused(id)
        hint.on(cell).onFocus(event)
      },
      tabIndex: id === tabStop ? 0 : -1,
      'aria-describedby': active && cellId(active) === id ? hint.id : undefined,
    }
  }

  return (
    <Stale when={isPlaceholderData}>
      <div className="mb-3 space-y-2">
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
        <p className={twJoin('text-sm text-zinc-700', isPlaceholderData && 'invisible')}>
          {explainMode(mode)} {example && `${m.for_example()} ${read(example)}`}
        </p>
      </div>
      <div className="overflow-x-auto">
        <table
          role="grid"
          className="border-separate border-spacing-0.5 text-sm"
          onKeyDown={moveFocus}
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
                    'max-w-28 truncate rounded-sm px-2 py-1 text-right font-medium',
                    at === baseColumn && baseClasses,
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
                    'sticky left-0 max-w-32 truncate rounded-sm py-1 pr-2 text-left font-medium sm:max-w-44',
                    rowAt === baseRow ? baseClasses : 'bg-white',
                    row.kind === 'value' ? 'font-mono' : 'text-zinc-600 italic',
                  )}
                >
                  {bucketLabel(row)}
                </th>
                {columns.map(({ bucket: column, at }) => {
                  const count = countAt(rowAt, at)
                  const base = mode === 'column' ? column.count : row.count
                  return (
                    <td
                      key={at}
                      {...cellProps({ row: rowAt, column: at })}
                      className={twJoin(
                        'min-w-16 rounded-sm px-2 py-1 text-right whitespace-nowrap tabular-nums',
                        cellFocus,
                        count === 0 ? 'text-zinc-500' : shade(count / base),
                      )}
                    >
                      {mode === 'count' ? formatCount(count) : formatShare(count, base)}
                    </td>
                  )
                })}
                <td
                  {...cellProps({ row: rowAt })}
                  className={twJoin(sumClasses, rowAt === baseRow && baseClasses)}
                >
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
                <td
                  key={at}
                  {...cellProps({ column: at })}
                  className={twJoin(sumClasses, at === baseColumn && baseClasses)}
                >
                  {formatCount(bucket.count)}
                </td>
              ))}
              <td {...cellProps({})} className={twJoin(sumClasses, 'font-medium')}>
                {formatCount(data.total)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      {active && (
        <Hint id={hint.id} anchor={hint.anchor} close={hint.close}>
          <p>{read(active)}</p>
        </Hint>
      )}
    </Stale>
  )
}
