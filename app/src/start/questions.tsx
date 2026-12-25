import { useQueries, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { twJoin } from 'tailwind-merge'
import type { AnalysisSearch } from '@/analysis/analysis-search'
import { useAnalysis, useDataset } from '@/analysis/use-analysis'
import { fresh } from '@/api/fresh'
import { breakdownQuery, matrixQuery, type Selection } from '@/api/queries'
import { regionLabel, statesOf } from '@/dataset/region'
import type { Filter } from '@/filter/filter'
import { views } from '@/layout/view-page'
import * as m from '@/paraglide/messages'
import { BarList } from '@/shared/bar-list'
import { cardClasses } from '@/shared/classes'
import { formatCount, formatDay } from '@/shared/format'
import { heat } from '@/shared/heat'

const tag = (key: string, value: string): Filter => ({ key, kind: 'in', values: [value] })
const ways = (dataset: string, filter: Filter): Selection => ({
  dataset,
  filters: [filter],
  types: ['way'],
})
const track = tag('highway', 'track')
const compared = ['track', 'path', 'footway', 'cycleway']

/** One question for each view, with its answer in small. */
export const Questions = () => (
  <section aria-labelledby="questions">
    <h2 id="questions" className="text-xl font-semibold">
      {m.start_questions()}
    </h2>
    <ul className="mt-3 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
      <BrowseCard />
      <TableCard />
      <CompareCard />
      <HistoryCard />
    </ul>
  </section>
)

type CardProps = {
  view: number
  title: string
  note: string
  search: AnalysisSearch
  children: React.ReactNode
}

const Card = ({ view, title, note, search, children }: CardProps) => {
  const { dataset } = useAnalysis()
  const { to, label, icon: Icon } = views[view] ?? views[0]
  return (
    <li className={twJoin(cardClasses, 'relative flex flex-col gap-4 p-5 hover:ring-blue-400')}>
      <div>
        <p className="flex items-center gap-2 text-sm font-semibold text-blue-700">
          <Icon className="size-5" />
          {label()}
        </p>
        <h3 className="mt-2 text-lg/6 font-semibold text-balance">
          <Link
            to={to}
            search={{ dataset: dataset.id, types: ['way'], ...search }}
            className="after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-blue-600"
          >
            {title}
          </Link>
        </h3>
      </div>
      <div className="min-h-32">{children}</div>
      <p className="mt-auto text-sm text-pretty text-slate-600">{note}</p>
    </li>
  )
}

const BrowseCard = () => {
  const { dataset } = useAnalysis()
  const data = fresh(
    useQuery(breakdownQuery(ways(dataset.id, track), { key: 'surface', limit: 4 })),
  )
  return (
    <Card
      view={0}
      title={m.question_browse()}
      note={data ? m.question_browse_note({ count: formatCount(data.total) }) : '…'}
      search={{ filters: ['highway=track'], by: 'surface' }}
    >
      {data && (
        <BarList
          rows={[
            ...data.values.map(({ value, count }) => ({ label: value, count, total: data.total })),
            {
              label: m.bucket_missing(),
              count: data.missing,
              total: data.total,
              tone: 'muted' as const,
            },
          ]}
        />
      )}
    </Card>
  )
}

const TableCard = () => {
  const { dataset } = useAnalysis()
  const data = fresh(
    useQuery(
      matrixQuery(ways(dataset.id, track), {
        row_key: 'surface',
        column_key: 'tracktype',
        rows: 5,
        columns: 5,
      }),
    ),
  )
  const values = (data?.columns ?? [])
    .flatMap((bucket, at) => (bucket.kind === 'value' ? [{ ...bucket, at }] : []))
    .toSorted((a, b) => a.value.localeCompare(b.value))
  return (
    <Card
      view={1}
      title={m.question_table()}
      note={m.question_table_note()}
      search={{ filters: ['highway=track'], by: 'surface', cross: 'tracktype' }}
    >
      {data && (
        <table
          aria-hidden
          className="w-full table-fixed border-separate border-spacing-0.5 text-xs"
        >
          <thead>
            <tr>
              <td className="w-22" />
              {values.map(({ value }) => (
                <th key={value} className="font-mono font-normal">
                  {value.replace('grade', '')}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map(
              (row, r) =>
                row.kind === 'value' && (
                  <tr key={row.value}>
                    <th className="truncate text-left font-mono font-normal">{row.value}</th>
                    {values.map(({ value, at }) => (
                      <td
                        key={value}
                        className={twJoin(
                          'h-5 ring-1 ring-slate-100 ring-inset',
                          heat(data.cells[r]?.[at] ?? 0, row.count),
                        )}
                      />
                    ))}
                  </tr>
                ),
            )}
          </tbody>
        </table>
      )}
    </Card>
  )
}

const CompareCard = () => {
  const { dataset } = useAnalysis()
  const answers = useQueries({
    queries: compared.map((value) =>
      breakdownQuery(ways(dataset.id, tag('highway', value)), { key: 'surface', limit: 1 }),
    ),
  }).map(fresh)
  const rows = answers.flatMap((data, at) =>
    data
      ? {
          label: compared[at] ?? '',
          isTag: true,
          count: data.missing,
          total: data.total,
          tone: 'muted' as const,
        }
      : [],
  )
  return (
    <Card
      view={2}
      title={m.question_compare()}
      note={m.question_compare_note()}
      search={{ groups: compared.map((value) => [`highway=${value}`]), by: 'surface' }}
    >
      <BarList rows={rows.toSorted((a, b) => b.count / b.total - a.count / a.total)} />
    </Card>
  )
}

const HistoryCard = () => {
  const { dataset } = useAnalysis()
  const { datasets } = useDataset()
  const states = statesOf(datasets, dataset.region)
  const answers = useQueries({
    queries:
      states.length < 2
        ? []
        : states.map(({ id }) =>
            breakdownQuery(ways(id, tag('highway', 'residential')), { key: 'surface', limit: 1 }),
          ),
  }).map(fresh)
  if (states.length < 2) {
    return (
      <Card
        view={3}
        title={m.question_worldwide()}
        note={m.question_worldwide_note()}
        search={{ filters: ['highway=crossing'], types: ['node'], by: 'crossing' }}
      >
        <ul className="space-y-1.5 font-mono text-sm">
          {['uncontrolled', 'marked', 'zebra'].map((value) => (
            <li key={value}>crossing={value}</li>
          ))}
        </ul>
      </Card>
    )
  }
  return (
    <Card
      view={3}
      title={m.question_history()}
      note={m.question_history_note({ region: regionLabel(dataset.region) })}
      search={{ filters: ['highway=residential'], by: 'surface' }}
    >
      <BarList
        rows={answers.flatMap((data, at) =>
          data
            ? {
                label: formatDay(states[at]?.timestamp ?? 0),
                count: data.missing,
                total: data.total,
                tone: 'muted' as const,
              }
            : [],
        )}
      />
    </Card>
  )
}
