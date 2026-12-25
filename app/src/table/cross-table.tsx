import { ArrowTrendingUpIcon, ViewColumnsIcon } from '@heroicons/react/24/outline'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useId } from 'react'
import { twJoin } from 'tailwind-merge'
import type { cellModes } from '@/analysis/analysis-search'
import { TABLE_SIZE } from '@/analysis/page-queries'
import { writeFilters } from '@/analysis/selection'
import { bucketTrait, noun, shareSentence, tableSentence } from '@/analysis/share-sentence'
import { useAnalysis } from '@/analysis/use-analysis'
import { matrixQuery, type Selection } from '@/api/queries'
import type { Bucket } from '@/api/schemas'
import { valueLabel } from '@/filter/describe-filter'
import { type Filter, narrow } from '@/filter/filter'
import * as m from '@/paraglide/messages'
import { Bar } from '@/shared/bar'
import { buttonClasses } from '@/shared/button'
import { useCellFocus } from '@/shared/cell-focus'
import { ErrorNote, Stale, Statement } from '@/shared/feedback'
import { formatCount, formatShare, formatWholeShare } from '@/shared/format'
import { heat, heatSteps } from '@/shared/heat'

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

/** Marks what is 100 % for the chosen cell. */
const baseClasses = 'bg-slate-200 shadow-[inset_3px_0_0_var(--color-slate-900)]'
const cellClasses =
  'cursor-pointer outline-slate-900 focus-visible:outline-2 focus-visible:-outline-offset-2'
const chosenClasses = 'outline-3 -outline-offset-2 outline-slate-900 outline-solid'

const cellId = (row: number, column: number) => `${row}:${column}`
/** Stands for all rows or all columns. */
const ALL = -1

type Props = {
  selection: Selection
  rowKey: string
  columnKey: string
  mode: (typeof cellModes)[number]
}

/** How often the values of two keys come together, as a table with the frequent pairs in dark. */
export const CrossTable = ({ selection, rowKey, columnKey, mode }: Props) => {
  const { changed } = useAnalysis()
  const statementId = useId()
  const options = { row_key: rowKey, column_key: columnKey, ...TABLE_SIZE }
  const { data, error, isPlaceholderData } = useQuery(matrixQuery(selection, options))

  const indexed = (buckets: Bucket[] = []) =>
    buckets.map((bucket, at) => ({ bucket, at })).filter(({ bucket }) => bucket.count > 0)
  const rows = indexed(data?.rows)
  const columns = indexed(data?.columns)
  const countAt = (row: number, column: number) => data?.cells[row]?.[column] ?? 0
  // The most frequent pair of values is the easiest one to picture.
  const pairs = rows.flatMap((row) => columns.map((column) => ({ row, column })))
  const isNamed = ({ row, column }: (typeof pairs)[number]) =>
    row.bucket.kind === 'value' && column.bucket.kind === 'value'
  const start = pairs.toSorted(
    (a, b) =>
      Number(isNamed(b)) - Number(isNamed(a)) ||
      countAt(b.row.at, b.column.at) - countAt(a.row.at, a.column.at),
  )[0]
  const exists = (id: string) => {
    const [r, c] = id.split(':').map(Number)
    const isIn = (all: typeof rows, at = ALL) => at === ALL || all.some((entry) => entry.at === at)
    return isIn(rows, r) && isIn(columns, c)
  }
  const focus = useCellFocus(
    start ? cellId(start.row.at, start.column.at) : cellId(ALL, ALL),
    exists,
  )
  if (error) return <ErrorNote error={error} />
  if (!data) return null

  const [activeRow = ALL, activeColumn = ALL] = focus.active.split(':').map(Number)
  const row = data.rows[activeRow]
  const column = data.columns[activeColumn]
  const inRow = row && bucketTrait(rowKey, row)
  const inColumn = column && bucketTrait(columnKey, column)

  /** What the number in the active cell says, in the current mode. */
  const read = () => {
    const ofAll = { selection, total: data.total }
    if (row && inRow && column && inColumn) {
      const count = countAt(activeRow, activeColumn)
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
    if (row && inRow) return shareSentence({ ...ofAll, count: row.count, has: [inRow] })
    if (column && inColumn) return shareSentence({ ...ofAll, count: column.count, has: [inColumn] })
    return tableSentence(selection, data.total)
  }

  const isActive = (r: number, c: number) => focus.active === cellId(r, c)
  const props = (r: number, c: number) => ({
    ...focus.cell(cellId(r, c)),
    'aria-describedby': isActive(r, c) ? statementId : undefined,
  })
  const things = noun(selection.types, 2)
  const largestRow = Math.max(...rows.map(({ bucket }) => bucket.count), 1)
  const largestColumn = Math.max(...columns.map(({ bucket }) => bucket.count), 1)
  let chosen = selection.filters
  if (row) chosen = narrow(chosen, bucketFilter(rowKey, row, data.rows))
  if (column) chosen = narrow(chosen, bucketFilter(columnKey, column, data.columns))

  return (
    <Stale when={isPlaceholderData}>
      {/* Room for two lines, so that the table stays in place when the text changes. */}
      <Statement
        id={statementId}
        text={isPlaceholderData ? '' : read()}
        className="mb-4 min-h-18 content-center"
      />
      <div className="overflow-x-auto pb-1">
        <table {...focus.table} className="w-full border-separate border-spacing-0.5 text-sm">
          <caption className="sr-only">
            {m.cross_caption({ row: rowKey, column: columnKey })}
          </caption>
          <thead>
            <tr aria-hidden className="hidden sm:table-row">
              <td />
              {columns.map(({ bucket, at }) => (
                <td key={at} className="h-12 p-0 align-bottom">
                  <span
                    className={twJoin(
                      'block min-h-0.5',
                      bucket.kind === 'value' ? 'bg-blue-400' : 'bg-slate-400',
                    )}
                    style={{ height: `${(44 * bucket.count) / largestColumn}px` }}
                  />
                </td>
              ))}
            </tr>
            <tr>
              <th scope="col" className="pr-2 text-left font-normal text-slate-600">
                {m.per_column({ noun: things })}
              </th>
              {columns.map(({ bucket, at }) => (
                <th
                  key={at}
                  scope="col"
                  title={bucketLabel(bucket)}
                  className={twJoin(
                    'max-w-28 truncate rounded-sm px-2 py-2 font-semibold',
                    mode === 'column' && at === activeColumn && baseClasses,
                    bucket.kind === 'value' ? 'font-mono' : 'font-normal text-slate-600 italic',
                  )}
                >
                  {bucketLabel(bucket)}
                </th>
              ))}
              <th
                scope="col"
                className="hidden w-32 pl-3 text-left font-normal text-slate-600 sm:table-cell"
              >
                {m.per_row({ noun: things })}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ bucket, at: r }) => (
              <tr key={r}>
                <th
                  scope="row"
                  title={bucketLabel(bucket)}
                  className={twJoin(
                    'sticky left-0 max-w-30 truncate rounded-sm py-2 pr-2 text-left sm:max-w-44',
                    mode === 'row' && r === activeRow ? twJoin(baseClasses, 'pl-2.5') : 'bg-white',
                    bucket.kind === 'value'
                      ? 'font-mono font-semibold'
                      : 'font-normal text-slate-600 italic',
                  )}
                >
                  {bucketLabel(bucket)}
                </th>
                {columns.map(({ bucket: inColumnBucket, at: c }) => {
                  const count = countAt(r, c)
                  const base = mode === 'column' ? inColumnBucket.count : bucket.count
                  return (
                    <td
                      key={c}
                      {...props(r, c)}
                      className={twJoin(
                        'h-9 px-2 text-right font-medium whitespace-nowrap tabular-nums sm:min-w-16 sm:px-2.5',
                        cellClasses,
                        heat(count, base),
                        isActive(r, c) && chosenClasses,
                      )}
                    >
                      {mode === 'count' ? (
                        formatCount(count)
                      ) : (
                        <>
                          <span className="sm:hidden">{formatWholeShare(count, base)}</span>
                          <span className="hidden sm:inline">{formatShare(count, base)}</span>
                        </>
                      )}
                    </td>
                  )
                })}
                <td
                  {...props(r, ALL)}
                  className={twJoin(
                    'hidden pl-3 tabular-nums sm:table-cell',
                    cellClasses,
                    isActive(r, ALL) && chosenClasses,
                  )}
                >
                  {formatCount(bucket.count)}
                  <Bar
                    count={bucket.count}
                    total={largestRow}
                    tone={bucket.kind === 'value' ? 'normal' : 'muted'}
                    className="h-1.5"
                  />
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" className="py-2 text-left font-normal text-slate-600">
                {m.sum()}
              </th>
              {columns.map(({ bucket, at }) => (
                <td
                  key={at}
                  {...props(ALL, at)}
                  className={twJoin(
                    'px-2.5 text-right text-slate-700 tabular-nums',
                    cellClasses,
                    isActive(ALL, at) && chosenClasses,
                  )}
                >
                  {formatCount(bucket.count)}
                </td>
              ))}
              <td
                {...props(ALL, ALL)}
                className={twJoin(
                  'hidden pl-3 font-semibold tabular-nums sm:table-cell',
                  cellClasses,
                  isActive(ALL, ALL) && chosenClasses,
                )}
              >
                {formatCount(data.total)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm text-slate-600">
          {mode === 'column' ? m.legend_column() : m.legend_row()}
          <span aria-hidden className="flex">
            {heatSteps.toReversed().map(({ from, classes }) => (
              <span
                key={from}
                className={twJoin('h-3 w-6 first:ring-1 first:ring-slate-200', classes)}
              />
            ))}
          </span>
          {m.legend_range()}
        </p>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/browse"
            search={changed({
              filters: writeFilters(chosen),
              by: undefined,
              cross: undefined,
              pick: undefined,
              bare: undefined,
            })}
            className={buttonClasses('outline')}
          >
            <ViewColumnsIcon className="size-5" />
            {m.browse_these({ noun: things })}
          </Link>
          <Link to="/history" search={changed({ by: rowKey })} className={buttonClasses('outline')}>
            <ArrowTrendingUpIcon className="size-5" />
            {m.see_history()}
          </Link>
        </div>
      </div>
    </Stale>
  )
}

/** The condition for a row or a column. The rarer values are all but the listed ones. */
const bucketFilter = (key: string, bucket: Bucket, buckets: Bucket[]): Filter => {
  switch (bucket.kind) {
    case 'value':
      return { key, kind: 'in', values: [bucket.value] }
    case 'missing':
      return { key, kind: 'missing', values: [] }
    case 'other':
      return {
        key,
        kind: 'not-in',
        values: buckets.flatMap((other) => (other.kind === 'value' ? other.value : [])),
      }
  }
}
