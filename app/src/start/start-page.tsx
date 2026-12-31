import { ChevronRightIcon, MagnifyingGlassIcon } from '@heroicons/react/20/solid'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { twJoin } from 'tailwind-merge'
import { noun } from '@/analysis/share-sentence'
import { useAnalysis, useDataset } from '@/analysis/use-analysis'
import { fresh } from '@/api/fresh'
import { countQuery, keysQuery } from '@/api/queries'
import { ExperimentCallout } from '@/layout/experiment'
import { DatasetMenu, TypesMenu } from '@/layout/heading'
import { SiteFooter } from '@/layout/site-footer'
import { SiteHeader } from '@/layout/site-header'
import { UnknownDataset } from '@/layout/view-page'
import * as m from '@/paraglide/messages'
import { SHORTCUT, useSearchDialog } from '@/search/search-context'
import { Bar } from '@/shared/bar'
import { cardClasses } from '@/shared/classes'
import { ErrorNote } from '@/shared/feedback'
import { formatCount, formatShare } from '@/shared/format'
import { Questions } from './questions'

/** Frequent, but about the origin of the data or a part of something else: no good first step. */
const isDull = (key: string) =>
  /^(addr|roof|building|source|ref|fixme|note|tiger|gnis)(:|$)/.test(key) && key !== 'building'
const FIRST_KEYS = 12

export const StartPage = () => {
  const { datasets, dataset, id } = useDataset()
  if (!dataset) return <UnknownDataset id={id ?? ''} datasets={datasets} />
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader search={false} experiment={false} />
      <main className="mx-auto w-full max-w-7xl flex-1 space-y-12 px-4 py-10 sm:px-6 sm:py-14">
        <ExperimentCallout />
        <section>
          <h1 className="text-3xl font-bold tracking-tight text-balance sm:text-4xl">
            {m.start_title()}
          </h1>
          <p className="mt-3 max-w-2xl text-lg text-pretty text-slate-700">{m.start_text()}</p>
          <BigSearch />
          <Everything />
        </section>
        <FrequentKeys />
        <Questions />
      </main>
      <SiteFooter />
    </div>
  )
}

const BigSearch = () => {
  const { open } = useSearchDialog()
  return (
    <button
      type="button"
      onClick={open}
      className="mt-7 flex h-15 w-full cursor-pointer items-center gap-4 rounded-xl bg-white px-5 text-left text-lg text-slate-600 shadow-lg ring-2 shadow-blue-600/10 ring-blue-600 hover:shadow-blue-600/20 focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-blue-600"
    >
      <MagnifyingGlassIcon className="size-6 shrink-0 text-blue-700" />
      <span className="flex-1 truncate">{m.search_placeholder()}</span>
      <kbd className="hidden rounded-sm bg-slate-100 px-2 py-1 font-mono text-xs text-slate-700 md:block">
        {SHORTCUT}
      </kbd>
    </button>
  )
}

const Everything = () => {
  const { selection } = useAnalysis()
  const data = fresh(useQuery(countQuery({ ...selection, filters: [] })))
  return (
    <p className="mt-4 flex flex-wrap items-center gap-x-2.5 text-slate-700">
      {m.start_with_all()}
      <strong className="font-bold text-slate-900 tabular-nums">
        {data ? formatCount(data.total) : '…'}
      </strong>
      <TypesMenu />
      {m.heading_in()}
      <DatasetMenu />
    </p>
  )
}

const FrequentKeys = () => {
  const { selection, changed } = useAnalysis()
  const { error, ...query } = useQuery(keysQuery({ ...selection, filters: [] }, { limit: 60 }))
  const data = fresh(query)
  const keys = (data?.keys ?? []).filter(({ key }) => !isDull(key)).slice(0, FIRST_KEYS)
  return (
    <section aria-labelledby="keys">
      <h2 id="keys" className="text-xl font-semibold">
        {m.start_keys()}
      </h2>
      {error && <ErrorNote error={error} />}
      <ul
        className={twJoin(
          cardClasses,
          'mt-3 grid min-h-40 gap-x-6 p-2 sm:grid-cols-2 lg:grid-cols-4',
        )}
      >
        {keys.map(({ key, count }) => (
          <li key={key}>
            <Link
              to="/browse"
              search={changed({ filters: undefined, by: key, pick: undefined, bare: undefined })}
              className="flex items-center gap-3 rounded-lg px-3 py-2.5 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              <span className="min-w-0 flex-1 text-sm">
                <span className="flex justify-between gap-2">
                  <span className="truncate font-mono font-semibold">{key}</span>
                  <span className="tabular-nums">{formatShare(count, data?.total ?? 0)}</span>
                </span>
                <Bar count={count} total={data?.total ?? 0} className="mt-1.5 h-1.5" />
              </span>
              <ChevronRightIcon className="size-4 text-slate-400" />
            </Link>
          </li>
        ))}
      </ul>
      {data && (
        <p className="mt-2 text-sm text-slate-600">
          {m.start_keys_note({
            count: formatCount(data.total),
            noun: noun(selection.types, data.total),
            keys: formatCount(data.distinct),
          })}
        </p>
      )}
    </section>
  )
}
