import {
  Combobox,
  ComboboxInput,
  ComboboxOption,
  ComboboxOptions,
  Dialog,
  DialogBackdrop,
  DialogPanel,
} from '@headlessui/react'
import { MagnifyingGlassIcon, PlusIcon } from '@heroicons/react/20/solid'
import { ViewColumnsIcon } from '@heroicons/react/24/outline'
import { useQuery } from '@tanstack/react-query'
import { useLocation, useNavigate } from '@tanstack/react-router'
import { useEffect, useEffectEvent, useState } from 'react'
import type { AnalysisSearch } from '@/analysis/analysis-search'
import { requiredKeys, writeFilters } from '@/analysis/selection'
import { ShareOf } from '@/analysis/share-of'
import { filterTrait, noun, shareSentence } from '@/analysis/share-sentence'
import { useAnalysis } from '@/analysis/use-analysis'
import { fresh } from '@/api/fresh'
import { countQuery, docsQuery, keysQuery, type Selection } from '@/api/queries'
import { writeGroups } from '@/compare/groups'
import { useGroups } from '@/compare/use-groups'
import type { Filter } from '@/filter/filter'
import { FilterText } from '@/filter/filter-text'
import * as m from '@/paraglide/messages'
import { BarList } from '@/shared/bar-list'
import { Button } from '@/shared/button'
import { ErrorNote, Statement } from '@/shared/feedback'
import { formatCount } from '@/shared/format'
import { TagText } from '@/shared/tag-text'
import { useDebounced } from '@/shared/use-debounced'
import { wikiPage } from '@/wiki/wiki-page'
import { type Hit, useHits } from './use-hits'

export const SearchDialog = ({ close }: { close: () => void }) => {
  const { selection, search, changed } = useAnalysis()
  const navigate = useNavigate()
  const [text, setText] = useState('')
  const all: Selection = { ...selection, filters: [] }
  const settled = useDebounced(text)
  const { groups, pending, error } = useHits(all, settled)
  const outdated = pending || text !== settled
  const best = groups[0]?.hits[0]
  /** Return was pressed before the list had caught up with the text. */
  const [wantsBest, setWantsBest] = useState(false)
  const comparison = useGroups()
  const isComparing = useLocation({ select: ({ pathname }) => pathname === '/compare' })

  const go = (to: '/browse' | '/compare', changes: Partial<AnalysisSearch>) => {
    void navigate({ to, search: changed(changes) })
    close()
  }
  const open = (hit: Hit) =>
    go('/browse', {
      filters: 'key' in hit ? undefined : writeFilters(hit.filters),
      by: 'key' in hit ? hit.key : undefined,
      pick: undefined,
      bare: undefined,
    })
  const compare = (filters: Filter[]) => {
    // What the comparison shows, or would show by itself, stays next to the new group.
    const before =
      isComparing || search.groups
        ? comparison.groups
        : [selection.filters].filter((group) => group.length > 0)
    go('/compare', { groups: writeGroups([...before, filters]), areas: undefined })
  }
  const openBest = useEffectEvent(() => {
    if (best) open(best)
  })
  useEffect(() => {
    if (wantsBest && !outdated) openBest()
  }, [wantsBest, outdated])

  return (
    <Dialog open onClose={close} className="relative z-30">
      <DialogBackdrop className="fixed inset-0 bg-slate-900/50" />
      <div className="fixed inset-0 overflow-y-auto sm:p-6 md:pt-[12vh]">
        <DialogPanel className="mx-auto min-h-full max-w-4xl overflow-hidden bg-white shadow-2xl sm:min-h-0 sm:rounded-xl">
          <Combobox<Hit | null> value={null} onChange={(hit) => hit && open(hit)}>
            {({ activeOption }) => (
              <>
                <div className="flex items-center gap-3 border-b border-slate-200 px-4">
                  <MagnifyingGlassIcon className="size-5 shrink-0 text-slate-600" />
                  <ComboboxInput
                    autoFocus
                    aria-label={m.search_open()}
                    placeholder={m.search_placeholder()}
                    className="h-14 min-w-0 flex-1 border-0 bg-transparent text-lg outline-hidden placeholder:text-slate-500 focus:ring-0"
                    value={text}
                    onChange={(event) => {
                      setText(event.target.value)
                      setWantsBest(false)
                    }}
                    onKeyDown={(event) => {
                      if (event.key !== 'Enter' || !outdated) return
                      event.preventDefault()
                      setWantsBest(true)
                    }}
                    autoComplete="off"
                    autoCapitalize="off"
                    spellCheck={false}
                  />
                  <button
                    type="button"
                    onClick={close}
                    className="cursor-pointer rounded-sm bg-slate-100 px-2 py-1 text-xs text-slate-700 hover:bg-slate-200"
                  >
                    {m.close()}
                  </button>
                </div>
                {error && <ErrorNote error={error} />}
                <div className="grid md:grid-cols-[11fr_9fr]">
                  <ComboboxOptions
                    static
                    as="div"
                    className="space-y-3 p-3 md:max-h-[60vh] md:min-h-80 md:overflow-y-auto"
                  >
                    {groups.map(({ title, hits }) => (
                      <section key={title} aria-label={title}>
                        <h2 className="px-3 pb-1 text-sm font-semibold text-slate-600">{title}</h2>
                        {hits.map((hit) => (
                          <ComboboxOption
                            key={hit.id}
                            value={hit}
                            className="flex cursor-pointer items-baseline justify-between gap-4 rounded-lg px-3 py-2.5 text-sm data-focus:bg-blue-100"
                          >
                            <HitText hit={hit} />
                            <span className="text-slate-600 tabular-nums">
                              {formatCount(hit.count)}
                            </span>
                          </ComboboxOption>
                        ))}
                      </section>
                    ))}
                    {groups.length === 0 && (
                      <p className="p-3 text-slate-600">
                        {text.trim() === '' || pending ? m.search_help() : m.nothing_found()}
                      </p>
                    )}
                  </ComboboxOptions>
                  <aside className="hidden border-l border-slate-200 bg-slate-50 p-6 md:block">
                    {activeOption && (
                      <Preview
                        key={activeOption.id}
                        hit={activeOption}
                        all={all}
                        onOpen={() => open(activeOption)}
                        onCompare={compare}
                      />
                    )}
                  </aside>
                </div>
              </>
            )}
          </Combobox>
        </DialogPanel>
      </div>
    </Dialog>
  )
}

const HitText = ({ hit }: { hit: Hit }) =>
  'key' in hit ? (
    <TagText name={hit.key} />
  ) : (
    <span>
      {hit.filters.map((filter, at) => (
        <span key={at}>
          {at > 0 && <span className="px-1.5 text-blue-700">{m.and()}</span>}
          <FilterText filter={filter} />
        </span>
      ))}
    </span>
  )

type PreviewProps = {
  hit: Hit
  all: Selection
  onOpen: () => void
  onCompare: (filters: Filter[]) => void
}

const Preview = ({ hit, all, onOpen, onCompare }: PreviewProps) => {
  const filters: Filter[] =
    'key' in hit ? [{ key: hit.key, kind: 'exists', values: [] }] : hit.filters
  const last = filters.at(-1)
  const trait = last && filterTrait(last)
  const selection = { ...all, filters }
  // What a combination adds to its first part. A single tag is measured against all objects.
  const before = { ...all, filters: filters.slice(0, -1) }
  const whole = fresh(useQuery(countQuery(before)))
  const counted = fresh(useQuery(countQuery(selection)))
  const keys = fresh(useQuery(keysQuery(selection, { limit: 10 })))
  const docs = useQuery(docsQuery(last?.key ?? '')).data
  const entry = last?.kind === 'in' ? docs?.values[last.values[0] ?? ''] : docs?.key
  const required = requiredKeys(filters)
  const others = (keys?.keys ?? []).filter(({ key }) => !required.has(key)).slice(0, 5)

  return (
    <div className="space-y-4">
      <h2 className="font-semibold">
        {filters.map((filter, at) => (
          <span key={at} className="block">
            <FilterText filter={filter} />
          </span>
        ))}
      </h2>
      {trait && whole && counted && (
        <Statement
          text={shareSentence({
            selection: before,
            total: whole.total,
            count: counted.total,
            has: [trait],
          })}
        />
      )}
      {entry && (
        <p className="line-clamp-4 text-sm text-slate-700">{wikiPage(entry)?.description}</p>
      )}
      {others.length > 0 && keys && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">
            {m.these_also_have({ noun: noun(all.types, 2) })}
          </h3>
          <ShareOf selection={selection} total={keys.total} />
          <BarList
            rows={others.map(({ key, count }) => ({ label: key, count, total: keys.total }))}
          />
        </section>
      )}
      <div className="flex flex-wrap gap-2">
        <Button look="solid" onClick={onOpen}>
          <ViewColumnsIcon className="size-5" />
          {m.open()}
        </Button>
        <Button onClick={() => onCompare(filters)}>
          <PlusIcon className="size-4" />
          {m.to_comparison()}
        </Button>
      </div>
    </div>
  )
}
