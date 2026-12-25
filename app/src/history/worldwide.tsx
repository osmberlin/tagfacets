import { XMarkIcon } from '@heroicons/react/16/solid'
import { useQueries, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { twJoin } from 'tailwind-merge'
import { AddFilter } from '@/analysis/filter-editor'
import { FIRST_ENTRIES } from '@/analysis/page-queries'
import { readFilters, writeFilters } from '@/analysis/selection'
import { useAnalysis } from '@/analysis/use-analysis'
import { fresh } from '@/api/fresh'
import { breakdownQuery } from '@/api/queries'
import { filterLabel, filtersLabel } from '@/filter/describe-filter'
import { type Filter, formatFilter } from '@/filter/filter'
import { FilterText } from '@/filter/filter-text'
import { FilterPopover } from '@/layout/heading'
import * as m from '@/paraglide/messages'
import { getLocale } from '@/paraglide/runtime'
import { cardClasses } from '@/shared/classes'
import { formatCount, formatDay } from '@/shared/format'
import { Segmented } from '@/shared/segmented'
import { chronologyQuery, cleanUpChronologies, hasChronology } from '@/taginfo/chronology-query'
import { countIn } from '@/taginfo/monthly'
import { seriesColors } from './colors'
import { type Line, LineChart } from './line-chart'

const MOST = seriesColors.length

const monthLabel = (month: number) =>
  new Intl.DateTimeFormat(getLocale(), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    Date.UTC(Math.floor(month / 12), month % 12),
  )

const formatChange = (n: number) =>
  new Intl.NumberFormat(getLocale(), { signDisplay: 'exceptZero' }).format(n)

/** Single tags over the years, in the whole world. Taginfo has no combinations and no regions. */
export const Worldwide = ({ by }: { by: string | undefined }) => {
  const { selection, search, adjust } = useAnalysis()
  const [scale, setScale] = useState<'shared' | 'own'>('shared')
  const [hovered, setHovered] = useState<number>()
  useEffect(() => void cleanUpChronologies(), [])

  // Never the values of the previous key: each tag is a request to Taginfo.
  const values = fresh(
    useQuery({
      ...breakdownQuery(selection, { key: by ?? '', limit: FIRST_ENTRIES }),
      enabled: by !== undefined,
    }),
  )?.values
  const ofKey = (values ?? [])
    .map(({ value }): Filter => ({ key: by ?? '', kind: 'in', values: [value] }))
    .filter(hasChronology)
    .slice(0, MOST)
  const ofQuestion = selection.filters.filter(hasChronology).slice(0, MOST)
  const tags = search.tags ? readFilters(search.tags).filter(hasChronology).slice(0, MOST) : ofKey

  const setTags = (next: Filter[]) => {
    const different = [...new Map(next.map((tag) => [formatFilter(tag), tag])).values()]
    adjust({ tags: writeFilters(different.slice(0, MOST)) ?? [] })
  }

  const answers = useQueries({ queries: tags.map(chronologyQuery) })
  const lines = answers.flatMap(({ data }, at): Line[] =>
    data
      ? [
          {
            id: filterLabel(tags[at] ?? { key: '', kind: 'exists', values: [] }),
            color: seriesColors[at] ?? '',
            data,
          },
        ]
      : [],
  )
  const last = Math.max(...lines.map(({ data }) => data.first + data.counts.length - 1))
  const month = hovered ?? last
  const until = lines[0]?.data.until
  const highest = Math.max(...lines.flatMap(({ data }) => data.counts))

  const presets = [
    ...(by !== undefined && ofKey.length > 0
      ? [{ value: 'key', label: m.values_of_key({ key: by }), tags: ofKey }]
      : []),
    ...(ofQuestion.length > 0
      ? [{ value: 'question', label: filtersLabel(ofQuestion), tags: ofQuestion }]
      : []),
  ]
  const shown = JSON.stringify(tags)

  return (
    <section aria-labelledby="worldwide" className={twJoin(cardClasses, 'space-y-4 p-4 sm:p-5')}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="worldwide" className="text-lg font-semibold">
            {m.worldwide_title()}
          </h2>
          <p className="text-sm text-slate-600">
            {m.worldwide_source()}
            {until && ` ${m.worldwide_until({ date: formatDay(Date.parse(until) / 1000) })}`}
          </p>
        </div>
        <div className="flex max-w-full flex-wrap gap-3">
          {presets.length > 1 && (
            <Segmented
              label={m.worldwide_tags()}
              options={presets}
              selected={presets.find((preset) => JSON.stringify(preset.tags) === shown)?.value}
              onSelect={(value) => {
                const preset = presets.find((other) => other.value === value)
                if (preset) setTags(preset.tags)
              }}
            />
          )}
          <Segmented
            label={m.scale_label()}
            options={[
              { value: 'shared', label: m.scale_shared() },
              { value: 'own', label: m.scale_own() },
            ]}
            selected={scale}
            onSelect={setScale}
          />
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
        {lines.length > 0 ? (
          <div>
            <LineChart
              lines={lines}
              ownScale={scale === 'own'}
              month={hovered}
              onMonth={setHovered}
              monthLabel={monthLabel}
            />
            <p className="mt-3 text-sm text-slate-600">
              {scale === 'own'
                ? m.scale_own_note()
                : m.scale_shared_note({ count: formatCount(highest) })}
            </p>
          </div>
        ) : (
          <p className="min-h-72 text-slate-600">
            {answers.some(({ isFetching }) => isFetching) ? m.loading() : m.worldwide_empty()}
          </p>
        )}
        <div>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-slate-600">
                <th scope="col" className="w-full py-1.5 text-left font-normal">
                  {m.tag()}
                </th>
                <th scope="col" className="py-1.5 text-right font-normal whitespace-nowrap">
                  {hovered === undefined ? m.today_and_change() : monthLabel(hovered)}
                </th>
                <td className="w-8" />
              </tr>
            </thead>
            <tbody>
              {tags.map((tag, at) => {
                const { data, error } = answers[at] ?? {}
                return (
                  <tr key={formatFilter(tag)} className="border-b border-slate-200">
                    <th scope="row" className="py-2 pr-2 text-left font-normal">
                      <span className="flex items-center gap-2.5">
                        <span
                          className="h-1 w-3.5 shrink-0"
                          style={{ background: seriesColors[at] }}
                        />
                        <FilterText filter={tag} />
                      </span>
                    </th>
                    <td className="py-2 text-right tabular-nums">
                      {error ? (
                        <span className="text-red-700">{m.worldwide_error()}</span>
                      ) : !data ? (
                        '…'
                      ) : (
                        <>
                          {formatCount(countIn(data, month))}
                          <span className="block text-xs text-slate-600">
                            {formatChange(countIn(data, month) - countIn(data, month - 12))}
                          </span>
                        </>
                      )}
                    </td>
                    <td className="text-right">
                      <button
                        type="button"
                        aria-label={m.remove({ name: filterLabel(tag) })}
                        onClick={() => setTags(tags.filter((other) => other !== tag))}
                        className="cursor-pointer rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
                      >
                        <XMarkIcon className="size-4" />
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {tags.length < MOST && (
            <div className="mt-3">
              <FilterPopover label={m.tag_add()}>
                {(close) => (
                  <AddFilter
                    selection={{ ...selection, filters: [], types: [] }}
                    kinds={['in', 'exists']}
                    onApply={(filter) => {
                      const added: Filter[] =
                        filter.kind === 'in'
                          ? filter.values.map((value) => ({ ...filter, values: [value] }))
                          : [filter]
                      setTags([...tags, ...added.filter(hasChronology)])
                      close()
                    }}
                  />
                )}
              </FilterPopover>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
