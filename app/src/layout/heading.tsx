import {
  Listbox,
  ListboxButton,
  ListboxOption,
  ListboxOptions,
  Popover,
  PopoverButton,
  PopoverPanel,
} from '@headlessui/react'
import { ChevronDownIcon, PlusIcon, XMarkIcon } from '@heroicons/react/16/solid'
import { useQuery } from '@tanstack/react-query'
import { twMerge } from 'tailwind-merge'
import { AddFilter, FilterEditor } from '@/analysis/filter-editor'
import { useAnalysis, useDataset } from '@/analysis/use-analysis'
import { countQuery } from '@/api/queries'
import { type Dataset, objectTypes } from '@/api/schemas'
import { datasetLabel, regionLabel } from '@/dataset/region'
import { filterLabel } from '@/filter/describe-filter'
import { FilterText } from '@/filter/filter-text'
import { typeLabel, typesLabel } from '@/filter/type-label'
import * as m from '@/paraglide/messages'
import { buttonClasses } from '@/shared/button'
import { checkboxClasses, popoverClasses } from '@/shared/classes'
import { formatCount, formatDay } from '@/shared/format'

/** A sentence with parts to change, such as "3,464,483 ways in Germany with highway=track". */
export const Heading = ({ children }: { children: React.ReactNode }) => (
  <h1 className="flex flex-wrap items-center gap-x-2.5 gap-y-2 text-lg text-slate-700 sm:text-xl">
    {children}
  </h1>
)

/** The question of the views that look at one selection. */
export const QuestionHeading = () => (
  <>
    <Heading>
      <Total />
      <TypesMenu />
      <span>{m.heading_in()}</span>
      <DatasetMenu />
      <Conditions />
    </Heading>
    <UnknownKeys />
  </>
)

const Total = () => {
  const { data, isPlaceholderData } = useQuery(countQuery(useAnalysis().selection))
  return (
    <strong
      aria-live="polite"
      className={`text-2xl font-bold tracking-tight text-slate-900 tabular-nums sm:text-3xl ${isPlaceholderData ? 'opacity-50' : ''}`}
    >
      {data ? formatCount(data.total) : '…'}
    </strong>
  )
}

const UnknownKeys = () => {
  const { data } = useQuery(countQuery(useAnalysis().selection))
  if (!data || data.unknown_keys.length === 0) return null
  return (
    <p className="mt-2 text-amber-800">{m.unknown_keys({ keys: data.unknown_keys.join(', ') })}</p>
  )
}

const menuClasses =
  'inline-flex h-9 cursor-pointer items-center gap-1 border-b-2 border-blue-300 font-semibold text-slate-900 hover:border-blue-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600'

export const TypesMenu = () => {
  const { selection, update } = useAnalysis()
  const { types } = selection
  const chosen = types.length === 0 ? objectTypes : types
  return (
    <Popover>
      <PopoverButton title={m.types_label()} className={menuClasses}>
        {typesLabel(types)}
        <ChevronDownIcon className="size-4 text-slate-600" />
      </PopoverButton>
      <PopoverPanel anchor="bottom start" className={twMerge(popoverClasses, 'p-2')}>
        <fieldset>
          <legend className="px-2 pt-1 pb-1.5 text-sm text-slate-600">{m.types_label()}</legend>
          {objectTypes.map((type) => {
            const next = objectTypes.filter((t) => (t === type) !== chosen.includes(t))
            return (
              <label
                key={type}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-2 hover:bg-blue-50 has-disabled:cursor-default"
              >
                <input
                  type="checkbox"
                  className={checkboxClasses}
                  checked={chosen.includes(type)}
                  // One type has to stay.
                  disabled={next.length === 0}
                  onChange={() =>
                    update({ types: next.length === objectTypes.length ? undefined : next })
                  }
                />
                {typeLabel(type)}
              </label>
            )
          })}
        </fieldset>
      </PopoverPanel>
    </Popover>
  )
}

export const DatasetMenu = () => {
  const { dataset, update } = useAnalysis()
  const { datasets } = useDataset()
  return (
    <Listbox value={dataset.id} onChange={(id) => update({ dataset: id })}>
      <ListboxButton title={m.dataset_label()} className={menuClasses}>
        {datasetLabel(datasets, dataset)}
        <ChevronDownIcon className="size-4 text-slate-600" />
      </ListboxButton>
      <DatasetOptions datasets={datasets} />
    </Listbox>
  )
}

/** Datasets with the date of their data, inside a `Listbox`. */
export const DatasetOptions = ({ datasets }: { datasets: Dataset[] }) => (
  <ListboxOptions anchor="bottom start" className={twMerge(popoverClasses, 'p-1')}>
    {datasets.map(({ id, region, timestamp }) => (
      <ListboxOption
        key={id}
        value={id}
        className="flex cursor-pointer items-baseline justify-between gap-6 rounded-lg px-3 py-2 data-focus:bg-blue-50 data-selected:font-semibold"
      >
        {regionLabel(region)}
        <span className="text-sm font-normal text-slate-600 tabular-nums">
          {timestamp === null ? id : formatDay(timestamp)}
        </span>
      </ListboxOption>
    ))}
  </ListboxOptions>
)

type ChipProps = {
  children: React.ReactNode
  /** Name for the button that takes the chip away. */
  name: string
  onRemove: () => void
}

/** A part of the question that can go away again. */
export const Chip = ({ children, name, onRemove }: ChipProps) => (
  <span className="inline-flex min-h-9 max-w-full items-stretch rounded-md bg-blue-50 text-base text-slate-900 ring-1 ring-blue-200 ring-inset">
    {children}
    <button
      type="button"
      aria-label={m.remove({ name })}
      onClick={(event) => {
        // The chip goes away, so the focus moves on to the button behind the chips.
        event.currentTarget.closest('h1')?.querySelector<HTMLElement>('[data-add]')?.focus()
        onRemove()
      }}
      className="cursor-pointer rounded-r-md px-2 text-slate-600 hover:bg-blue-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
    >
      <XMarkIcon className="size-4" />
    </button>
  </span>
)

const panelClasses = twMerge(popoverClasses, 'w-96')

/** The conditions as chips. A click on one of them opens it for changes. */
export const Conditions = () => {
  const { selection, setFilters, addFilter } = useAnalysis()
  const { filters } = selection
  return (
    <>
      {filters.length > 0 && <span>{m.heading_with()}</span>}
      {filters.map((filter, at) => (
        // By position, so that focus stays on a condition that changes.
        <Chip
          key={at}
          name={filterLabel(filter)}
          onRemove={() => setFilters(filters.filter((_, i) => i !== at))}
        >
          <Popover className="flex min-w-0">
            <PopoverButton className="cursor-pointer rounded-l-md py-1 pl-3 text-left hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-blue-600">
              <FilterText filter={filter} />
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
        </Chip>
      ))}
      <FilterPopover label={m.condition()}>
        {(close) => (
          <AddFilter
            selection={selection}
            onApply={(filter, replaced) => {
              if (replaced === undefined) addFilter(filter)
              else setFilters(filters.map((old, i) => (i === replaced ? filter : old)))
              close()
            }}
          />
        )}
      </FilterPopover>
    </>
  )
}

type FilterPopoverProps = { label: string; children: (close: () => void) => React.ReactNode }

/** A button that opens a form for one more condition, group or tag. */
export const FilterPopover = ({ label, children }: FilterPopoverProps) => (
  <Popover className="flex">
    <PopoverButton data-add className={buttonClasses('outline')}>
      <PlusIcon className="size-4" />
      {label}
    </PopoverButton>
    <PopoverPanel anchor="bottom start" className={panelClasses}>
      {({ close }) => <>{children(close)}</>}
    </PopoverPanel>
  </Popover>
)
