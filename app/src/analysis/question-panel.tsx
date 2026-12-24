import { Popover, PopoverButton, PopoverPanel } from '@headlessui/react'
import { PlusIcon, XMarkIcon } from '@heroicons/react/16/solid'
import { objectTypes } from '@/api/schemas'
import { kindLabel, valuesLabel } from '@/filter/describe-filter'
import { formatFilter } from '@/filter/filter'
import { typeLabel } from '@/filter/type-label'
import * as m from '@/paraglide/messages'
import { buttonClasses } from '@/shared/button'
import { Segmented } from '@/shared/segmented'
import { AddFilter, FilterEditor } from './filter-editor'
import { useAnalysis } from './use-analysis'

const panelClasses =
  'z-20 w-96 max-w-[calc(100vw-2rem)] rounded-xl bg-white p-4 shadow-lg ring-1 ring-zinc-200 [--anchor-gap:--spacing(2)] [--anchor-padding:--spacing(4)]'

/** Which objects: the conditions and the object types. */
export const QuestionPanel = () => {
  const { selection, setFilters, addFilter, update } = useAnalysis()
  const { filters, types } = selection

  const toggleType = (type: (typeof objectTypes)[number]) => {
    const next = objectTypes.filter((t) => (t === type) !== types.includes(t))
    update({ types: next.length === 0 || next.length === objectTypes.length ? undefined : next })
  }

  return (
    <section
      aria-label={m.question_title()}
      className="flex flex-wrap items-center gap-2 rounded-xl bg-white p-4 shadow-xs ring-1 ring-zinc-200"
    >
      <h1 className="mr-1 text-sm font-medium text-zinc-700">{m.question_title()}</h1>
      <ul className="contents">
        {filters.map((filter, at) => (
          <li
            key={formatFilter(filter)}
            className="flex items-stretch rounded-md bg-blue-50 text-sm text-blue-900 ring-1 ring-blue-200"
          >
            <Popover className="flex">
              <PopoverButton className="cursor-pointer rounded-l-md px-2.5 py-1.5 text-left hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-blue-700">
                <span className="font-mono font-medium">{filter.key}</span>{' '}
                <span className="text-blue-800">{kindLabel(filter.kind)}</span>{' '}
                <span className="font-mono font-medium break-all">{valuesLabel(filter)}</span>
              </PopoverButton>
              <PopoverPanel anchor="bottom start" className={panelClasses}>
                {({ close }) => (
                  <FilterEditor
                    initial={filter}
                    selection={{ ...selection, filters: filters.filter((_, i) => i !== at) }}
                    onApply={(changed) => {
                      setFilters(filters.map((old, i) => (i === at ? changed : old)))
                      close()
                    }}
                  />
                )}
              </PopoverPanel>
            </Popover>
            <button
              type="button"
              aria-label={m.filter_remove({ filter: formatFilter(filter) })}
              onClick={() => setFilters(filters.filter((_, i) => i !== at))}
              className="cursor-pointer rounded-r-md px-1.5 hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-blue-700"
            >
              <XMarkIcon className="size-4" />
            </button>
          </li>
        ))}
      </ul>
      <Popover>
        <PopoverButton className={buttonClasses('outline')}>
          <PlusIcon className="size-4" />
          {m.filter_add()}
        </PopoverButton>
        <PopoverPanel anchor="bottom start" className={panelClasses}>
          {({ close }) => (
            <AddFilter
              selection={selection}
              onAdd={(filter) => {
                addFilter(filter)
                close()
              }}
            />
          )}
        </PopoverPanel>
      </Popover>
      <div className="ml-auto">
        <Segmented
          label={m.types_label()}
          options={objectTypes.map((type) => ({ value: type, label: typeLabel(type) }))}
          selected={types.length === 0 ? objectTypes : types}
          onToggle={toggleType}
        />
      </div>
    </section>
  )
}
