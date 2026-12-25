import { ArrowsRightLeftIcon } from '@heroicons/react/20/solid'
import { useQuery } from '@tanstack/react-query'
import { twJoin } from 'tailwind-merge'
import { FIRST_ENTRIES } from '@/analysis/page-queries'
import { requiredKeys } from '@/analysis/selection'
import { useAnalysis } from '@/analysis/use-analysis'
import { keysQuery } from '@/api/queries'
import { QuestionHeading } from '@/layout/heading'
import { ViewPage } from '@/layout/view-page'
import * as m from '@/paraglide/messages'
import { Button } from '@/shared/button'
import { cardClasses } from '@/shared/classes'
import { ErrorNote } from '@/shared/feedback'
import { ColumnsIcon, RowsIcon } from '@/shared/icons'
import { Segmented } from '@/shared/segmented'
import { CrossTable } from './cross-table'
import { Fields } from './fields'

export const TablePage = () => (
  <ViewPage
    heading={QuestionHeading}
    intro={{ id: 'table', title: m.intro_table_title(), text: m.intro_table_text() }}
    content={Table}
  />
)

const Table = () => {
  const { selection, search, update, adjust } = useAnalysis()
  const { data, error } = useQuery(keysQuery(selection, { limit: FIRST_ENTRIES }))
  if (error) return <ErrorNote error={error} />

  // Whoever has not chosen yet sees the two most frequent keys.
  const required = requiredKeys(selection.filters)
  const keys = (data?.keys ?? []).map(({ key }) => key).filter((key) => !required.has(key))
  const rows = search.by ?? keys.find((key) => key !== search.cross)
  const columns =
    (search.cross === rows ? undefined : search.cross) ?? keys.find((key) => key !== rows)
  const mode = search.cells ?? 'row'

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <Fields
        rows={rows}
        columns={columns}
        onRows={(key) => update({ by: key, cross: key === columns ? rows : columns })}
        onColumns={(key) => update({ cross: key, by: key === rows ? columns : rows })}
      />
      <section
        aria-label={m.view_table()}
        className={twJoin(cardClasses, 'min-w-0 space-y-4 p-4 sm:p-5')}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Axis icon={<RowsIcon />} label={m.rows()} name={rows} />
            <Button
              aria-label={m.swap()}
              title={m.swap()}
              className="px-2"
              onClick={() => update({ by: columns, cross: rows })}
            >
              <ArrowsRightLeftIcon className="size-5" />
            </Button>
            <Axis icon={<ColumnsIcon />} label={m.columns()} name={columns} />
          </div>
          <Segmented
            label={m.cells_label()}
            options={[
              { value: 'count', label: m.cells_count() },
              { value: 'row', label: m.cells_row() },
              { value: 'column', label: m.cells_column() },
            ]}
            selected={mode}
            onSelect={(cells) => adjust({ cells: cells === 'row' ? undefined : cells })}
          />
        </div>
        {rows !== undefined && columns !== undefined ? (
          <CrossTable
            key={`${rows} ${columns}`}
            selection={selection}
            rowKey={rows}
            columnKey={columns}
            mode={mode}
          />
        ) : (
          data && <p className="text-slate-600">{m.table_empty()}</p>
        )}
      </section>
    </div>
  )
}

type AxisProps = { icon: React.ReactNode; label: string; name: string | undefined }

const Axis = ({ icon, label, name }: AxisProps) => (
  <span className="flex items-center gap-2 text-sm text-slate-600">
    {icon}
    <span className="max-sm:sr-only">{label}</span>
    <span className="inline-flex min-h-9 items-center rounded-md bg-blue-50 px-3 font-mono text-base font-semibold wrap-anywhere text-slate-900 ring-1 ring-blue-200 ring-inset">
      {name ?? '…'}
    </span>
  </span>
)
