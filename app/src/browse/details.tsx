import { ArrowRightIcon, PlusIcon } from '@heroicons/react/20/solid'
import {
  ArrowTrendingUpIcon,
  ChartBarIcon,
  MapPinIcon,
  TableCellsIcon,
} from '@heroicons/react/24/outline'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { twJoin } from 'tailwind-merge'
import { FIRST_ENTRIES } from '@/analysis/page-queries'
import { requiredKeys, withoutLast } from '@/analysis/selection'
import { ShareOf } from '@/analysis/share-of'
import {
  type FilterTrait,
  filterTrait,
  noun,
  shareInWords,
  shareSentence,
} from '@/analysis/share-sentence'
import { useAnalysis, useDataset } from '@/analysis/use-analysis'
import { fresh } from '@/api/fresh'
import { breakdownQuery, countQuery, docsQuery, keysQuery, type Selection } from '@/api/queries'
import { readGroups, writeGroups } from '@/compare/groups'
import { firstAreas } from '@/dataset/region'
import { filtersLabel, valueLabel } from '@/filter/describe-filter'
import type { Filter } from '@/filter/filter'
import { FilterText } from '@/filter/filter-text'
import { overpassUrl } from '@/filter/overpass'
import * as m from '@/paraglide/messages'
import { BarList } from '@/shared/bar-list'
import { Button, buttonClasses } from '@/shared/button'
import { Statement } from '@/shared/feedback'
import { bold, RichText } from '@/shared/rich-text'
import { KeyDocs } from '@/wiki/key-docs'
import { wikiPage, wikiUrl } from '@/wiki/wiki-page'

type Props = { pick: Filter | undefined; bare: boolean; onPhone: boolean }

/** What the selected row means, and where to go from there. */
export const Details = ({ pick, bare, onPhone }: Props) => {
  const { selection, search } = useAnalysis()
  const { filters } = selection
  const path = filtersLabel(filters)
  return (
    <section
      aria-label={m.details_label()}
      className={twJoin('min-w-0 space-y-4 bg-slate-50 p-5 lg:block', onPhone ? 'block' : 'hidden')}
    >
      {(pick || bare) && path !== '' && (
        <p className="mb-1 font-mono text-sm wrap-anywhere text-slate-600">{path} +</p>
      )}
      {bare ? (
        <BareDetails />
      ) : pick ? (
        <PickDetails key={JSON.stringify(pick)} pick={pick} />
      ) : (
        <>
          {search.by !== undefined ? (
            <KeyDetails by={search.by} />
          ) : (
            filters.length > 0 && <SelectionDetails />
          )}
          {filters.length === 0 && search.by === undefined && (
            <p className="text-pretty text-slate-600">{m.details_empty()}</p>
          )}
          <Actions />
        </>
      )}
    </section>
  )
}

const Title = ({ children }: { children: React.ReactNode }) => (
  <h2 className="text-xl font-semibold tracking-tight">{children}</h2>
)

type ShareProps = {
  selection: Selection
  trait: FilterTrait
  /** Measure against the objects that have the key, as the list of its values does. */
  withKey?: boolean
}

/** The share of the selected objects that have `trait`. */
const Share = ({ selection, trait, withKey = false }: ShareProps) => {
  const { key, kind } = trait
  const within = { key, kind: 'exists' as const }
  const and = (filter: Filter) =>
    countQuery({ ...selection, filters: [...selection.filters, filter] })
  const whole = fresh(useQuery(withKey ? and({ ...within, values: [] }) : countQuery(selection)))
  const part = fresh(useQuery(and({ key, kind, values: 'value' in trait ? [trait.value] : [] })))
  return (
    <Statement
      className="min-h-18"
      text={
        whole && part
          ? shareSentence({
              selection,
              ...(withKey && { within }),
              total: whole.total,
              count: part.total,
              has: [trait],
            })
          : ''
      }
    />
  )
}

/** Without a selected row: the last condition of the question. */
const SelectionDetails = () => {
  const { selection } = useAnalysis()
  const last = selection.filters.at(-1)
  const trait = last && filterTrait(last)
  if (!last) return null
  const before = withoutLast(selection)
  return (
    <>
      <Title>
        <FilterText filter={last} />
      </Title>
      {trait && (
        <Share
          selection={before}
          trait={trait}
          withKey={before.filters.length === 0 && last.kind === 'in'}
        />
      )}
      <Description filter={last} />
    </>
  )
}

const KeyDetails = ({ by }: { by: string }) => {
  const { selection } = useAnalysis()
  return (
    <>
      <Title>
        <span className="font-mono wrap-anywhere">{by}</span>
      </Title>
      <Share selection={selection} trait={{ key: by, kind: 'exists' }} />
      <KeyDocs name={by} />
    </>
  )
}

/** What the wiki says about a tag. */
const Description = ({ filter: { key, kind, values } }: { filter: Filter }) => {
  const docs = useQuery(docsQuery(key)).data
  const entry = kind === 'in' && values.length === 1 ? docs?.values[values[0] ?? ''] : undefined
  const page = entry && wikiPage(entry)
  if (!page) return null
  return (
    <p className="text-sm text-pretty text-slate-700">
      {page.description}{' '}
      <a
        href={wikiUrl(page.title)}
        target="_blank"
        rel="noreferrer"
        className="text-blue-700 underline"
      >
        {m.wiki_link()}
      </a>
    </p>
  )
}

const PickDetails = ({ pick }: { pick: Filter }) => {
  const { selection } = useAnalysis()
  const trait = filterTrait(pick)
  return (
    <>
      <Title>
        <FilterText filter={pick} />
      </Title>
      {trait && <Share selection={selection} trait={trait} />}
      <Description filter={pick} />
      {pick.kind === 'missing' ? <MissingDetails pick={pick} /> : <Companion pick={pick} />}
      <Actions pick={pick} />
    </>
  )
}

/** How the selected objects split by the key they carry most often besides the chosen ones. */
const Companion = ({ pick }: { pick: Filter }) => {
  const { selection } = useAnalysis()
  const chosen = { ...selection, filters: [...selection.filters, pick] }
  const data = fresh(useQuery(keysQuery(chosen, { limit: 10 })))
  const required = requiredKeys(chosen.filters)
  const key = data?.keys.find((entry) => !required.has(entry.key))?.key
  const split = fresh(
    useQuery({
      ...breakdownQuery(chosen, { key: key ?? '', limit: 5 }),
      enabled: key !== undefined,
    }),
  )
  if (key === undefined || !split) return null
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">
        <RichText text={m.with_that({ key: bold(key) })} />
      </h3>
      <ShareOf selection={chosen} total={split.total} />
      <BarList
        rows={[
          ...split.values.map(({ value, count }) => ({
            label: valueLabel(value),
            count,
            total: split.total,
          })),
          {
            label: m.bucket_missing(),
            count: split.missing,
            total: split.total,
            tone: 'muted' as const,
          },
        ]}
      />
    </section>
  )
}

const MissingDetails = ({ pick }: { pick: Filter }) => {
  const { selection } = useAnalysis()
  const without = { ...selection, filters: [...selection.filters, pick] }
  const data = fresh(useQuery(keysQuery(without, { limit: 10 })))
  const required = requiredKeys(selection.filters)
  const others = (data?.keys ?? []).filter(({ key }) => !required.has(key)).slice(0, 4)
  return (
    <>
      <MissingReasons />
      {data && others.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">
            {m.instead_they_have({ noun: noun(selection.types, 2) })}
          </h3>
          <ShareOf selection={without} total={data.total} />
          <BarList
            rows={[
              ...others.map(({ key, count }) => ({ label: key, count, total: data.total })),
              {
                label: m.no_other_tag(),
                count: data.no_other_key,
                total: data.total,
                tone: 'muted' as const,
              },
            ]}
          />
          {data.no_other_key > 0 && selection.filters.length > 0 && (
            <p className="text-sm text-pretty text-slate-700">
              {m.probably_unmapped({
                share: shareInWords(data.no_other_key, data.total),
                conditions: filtersLabel(selection.filters),
                key: pick.key,
              })}
            </p>
          )}
        </section>
      )}
    </>
  )
}

const MissingReasons = () => (
  <section className="space-y-1.5 text-sm text-slate-700">
    <h3 className="font-semibold text-slate-900">{m.missing_title()}</h3>
    <ul className="list-disc space-y-1 pl-5">
      {[
        [m.missing_unmapped(), m.missing_unmapped_text()],
        [m.missing_implied(), m.missing_implied_text()],
        [m.missing_unfit(), m.missing_unfit_text()],
      ].map(([title, text]) => (
        <li key={title}>
          <strong className="font-semibold">{title}</strong> {text}
        </li>
      ))}
    </ul>
  </section>
)

const BareDetails = () => {
  const { selection, dataset, changed } = useAnalysis()
  const { datasets } = useDataset()
  const data = fresh(useQuery(keysQuery(selection, { limit: FIRST_ENTRIES })))
  return (
    <>
      <Title>{m.no_other_tag()}</Title>
      {data && (
        <Statement
          text={shareSentence({
            selection,
            total: data.total,
            count: data.no_other_key,
            has: [{ kind: 'bare' }],
          })}
        />
      )}
      <p className="text-sm text-pretty text-slate-700">{m.bare_text()}</p>
      {datasets.length > 1 && (
        <Link
          to="/compare"
          search={changed({ areas: firstAreas(datasets, dataset) })}
          className={buttonClasses('solid')}
        >
          <ChartBarIcon className="size-5" />
          {m.compare_areas()}
        </Link>
      )}
    </>
  )
}

/** Where to go with the question and, if there is one, the selected row. */
const Actions = ({ pick }: { pick?: Filter }) => {
  const { selection, search, changed, setFilters } = useAnalysis()
  const { filters, types } = selection
  const { by } = search
  const chosen = pick ? [...filters, pick] : filters
  const siblings = fresh(
    useQuery({
      ...breakdownQuery(selection, { key: pick?.key ?? '', limit: FIRST_ENTRIES }),
      enabled: pick?.kind === 'in',
    }),
  )
  /** Alone, a group has nothing to be compared with, so its most frequent siblings join it. */
  const alike = (siblings?.values ?? [])
    .filter(({ value }) => value !== pick?.values[0])
    .slice(0, 3)
    .map(({ value }): Filter[] => [
      ...filters,
      { key: pick?.key ?? '', kind: 'in', values: [value] },
    ])
  const groups = writeGroups(
    search.groups ? [...readGroups(search.groups), chosen] : [chosen, ...alike],
  )

  return (
    <div className="flex flex-wrap gap-2 pt-1">
      {pick && (
        <Button
          look="solid"
          onClick={() => setFilters(chosen, { by: undefined, items: undefined })}
        >
          <ArrowRightIcon className="size-4" />
          {m.go_on()}
        </Button>
      )}
      {by !== undefined && (
        <Link
          to="/table"
          search={changed({ cross: undefined })}
          className={buttonClasses('outline')}
        >
          <TableCellsIcon className="size-5" />
          {m.as_table()}
        </Link>
      )}
      {pick && (
        <Link
          to="/compare"
          search={changed({ groups, areas: undefined })}
          className={buttonClasses('outline')}
        >
          <PlusIcon className="size-4" />
          {m.to_comparison()}
        </Link>
      )}
      {by !== undefined && (
        <Link to="/history" search={changed({})} className={buttonClasses('outline')}>
          <ArrowTrendingUpIcon className="size-5" />
          {m.view_history()}
        </Link>
      )}
      {chosen.length > 0 && (
        <a
          href={overpassUrl(chosen, types)}
          target="_blank"
          rel="noreferrer"
          title={m.show_on_map_title()}
          className={buttonClasses('outline')}
        >
          <MapPinIcon className="size-5" />
          {m.show_on_map()}
        </a>
      )}
    </div>
  )
}
