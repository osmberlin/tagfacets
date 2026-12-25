import { ChevronLeftIcon } from '@heroicons/react/20/solid'
import { useEffect, useRef } from 'react'
import { twJoin } from 'tailwind-merge'
import { lastStep, withoutLast } from '@/analysis/selection'
import { useAnalysis } from '@/analysis/use-analysis'
import { formatFilter, parseFilter } from '@/filter/filter'
import { QuestionHeading } from '@/layout/heading'
import { ViewPage } from '@/layout/view-page'
import * as m from '@/paraglide/messages'
import { Button } from '@/shared/button'
import { cardClasses } from '@/shared/classes'
import { Details } from './details'
import { BARE, KeysColumn } from './keys-column'
import { ValuesColumn } from './values-column'

export const BrowsePage = () => (
  <ViewPage
    heading={QuestionHeading}
    intro={{ id: 'browse', title: m.intro_browse_title(), text: m.intro_browse_text() }}
    content={Browse}
  />
)

const Browse = () => {
  const { selection, search, update, adjust, setFilters } = useAnalysis()
  const { filters } = selection
  const { by, items, bare } = search
  const last = lastStep(selection)
  const before = withoutLast(selection)
  const pick = search.pick === undefined ? undefined : parseFilter(search.pick)
  const isFirstStep = filters.length === 0

  // Choosing a row on the left replaces the columns. The focus then goes on to the next choice,
  // instead of back to the top of the page.
  const columns = useRef<HTMLDivElement>(null)
  const path = JSON.stringify(filters)
  const shown = useRef(path)
  useEffect(() => {
    if (shown.current === path) return
    shown.current = path
    if (document.activeElement !== document.body) return
    const headings = columns.current?.querySelectorAll<HTMLElement>('[data-column]')
    headings?.[last ? 2 : 0]?.focus({ preventScroll: true })
  }, [path, last])

  /** The part of the page that a phone shows. */
  const focus = pick || bare ? 'details' : by === undefined ? 'keys' : 'values'
  const back = () => {
    if (pick || bare) update({ pick: undefined, bare: undefined })
    else if (by !== undefined) update({ by: undefined, items: undefined })
    else setFilters(before.filters, { by: filters.at(-1)?.key })
  }
  const nothingOpen = { pick: undefined, bare: undefined, items: undefined }

  return (
    <div>
      {(focus !== 'keys' || !isFirstStep) && (
        <Button look="quiet" onClick={back} className="mb-2 lg:hidden">
          <ChevronLeftIcon className="size-5" />
          {m.back()}
        </Button>
      )}
      <div
        ref={columns}
        className={twJoin(
          cardClasses,
          'grid overflow-hidden',
          last
            ? 'lg:grid-cols-[repeat(4,minmax(0,1fr))_minmax(0,1.6fr)]'
            : 'lg:grid-cols-[repeat(2,minmax(0,1fr))_minmax(0,1.6fr)]',
        )}
      >
        {last && (
          <>
            <KeysColumn
              key={`before ${JSON.stringify(before.filters)}`}
              selection={before}
              title={m.keys()}
              selected={last.key}
              onPhone={false}
              onKey={(key) => setFilters(before.filters, { by: key, items: undefined })}
            />
            <ValuesColumn
              key={`before ${last.key}`}
              selection={before}
              by={last.key}
              selected={last}
              onPhone={false}
              onSelect={(filter) => setFilters([...before.filters, filter])}
              leadsOn
            />
          </>
        )}
        <KeysColumn
          key={JSON.stringify(filters)}
          selection={selection}
          title={isFirstStep ? m.keys() : m.next_step()}
          selected={
            bare ? BARE : search.next && pick?.kind === 'in' ? `${by}=${pick.values[0]}` : by
          }
          onPhone={focus === 'keys'}
          onKey={(key) => update({ ...nothingOpen, by: key })}
          asNextStep={{
            tags: search.next === 'tags',
            onMode: (tags) => adjust({ next: tags ? 'tags' : undefined }),
            onTag: (key, value) => {
              const filter = { key, kind: 'in' as const, values: [value] }
              if (isFirstStep) setFilters([filter], { by: undefined })
              else update({ ...nothingOpen, by: key, pick: formatFilter(filter) })
            },
            onBare: () => update({ ...nothingOpen, by: undefined, bare: true }),
          }}
        />
        {by === undefined ? (
          <div className="hidden border-r border-slate-200 p-6 text-slate-600 lg:block">
            {m.choose_key()}
          </div>
        ) : (
          <ValuesColumn
            key={`${by} ${items}`}
            selection={selection}
            by={by}
            selected={pick}
            onPhone={focus === 'values'}
            onSelect={(filter) =>
              isFirstStep
                ? setFilters([filter], { by: undefined, items: undefined })
                : update({ pick: formatFilter(filter), bare: undefined })
            }
            leadsOn={isFirstStep}
            items={items ?? false}
            onItems={(on) => adjust({ items: on || undefined, pick: undefined })}
          />
        )}
        <Details onPhone={focus !== 'keys' || !isFirstStep} pick={pick} bare={bare ?? false} />
      </div>
    </div>
  )
}
