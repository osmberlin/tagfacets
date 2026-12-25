import { Listbox, ListboxButton } from '@headlessui/react'
import { PlusIcon } from '@heroicons/react/16/solid'
import { twJoin } from 'tailwind-merge'
import { AddFilter } from '@/analysis/filter-editor'
import { useAnalysis, useDataset } from '@/analysis/use-analysis'
import type { Dataset } from '@/api/schemas'
import { datasetLabel, firstAreas } from '@/dataset/region'
import { filtersLabel, valueLabel } from '@/filter/describe-filter'
import type { Filter } from '@/filter/filter'
import { FilterText } from '@/filter/filter-text'
import {
  Chip,
  Conditions,
  DatasetMenu,
  DatasetOptions,
  FilterPopover,
  Heading,
  TypesMenu,
} from '@/layout/heading'
import { ViewPage } from '@/layout/view-page'
import * as m from '@/paraglide/messages'
import { buttonClasses } from '@/shared/button'
import { cardClasses } from '@/shared/classes'
import { Segmented } from '@/shared/segmented'
import { Comparison, type Subject } from './comparison'
import { MOST_GROUPS } from './groups'
import { useGroups } from './use-groups'

const useAreas = () => {
  const { search, dataset, update } = useAnalysis()
  const { datasets } = useDataset()
  const areas = (search.areas ?? []).flatMap((id) => datasets.find((d) => d.id === id) ?? [])
  return {
    datasets,
    areas,
    byArea: search.areas !== undefined,
    /** This dataset first, then the others. */
    start: () => update({ areas: firstAreas(datasets, dataset) }),
    setAreas: (next: Dataset[]) => update({ areas: next.map(({ id }) => id) }),
  }
}

export const ComparePage = () => (
  <ViewPage
    heading={CompareHeading}
    intro={{ id: 'compare', title: m.intro_compare_title(), text: m.intro_compare_text() }}
    content={Compare}
  />
)

const CompareHeading = () => {
  const { selection } = useAnalysis()
  const { groups, setGroups } = useGroups()
  const { byArea, areas, datasets, setAreas } = useAreas()
  const unused = datasets.filter((dataset) => !areas.includes(dataset))

  if (byArea) {
    return (
      <Heading>
        <TypesMenu />
        <Conditions />
        <span>{m.heading_compared()}</span>
        {areas.map((area) => (
          <Chip
            key={area.id}
            name={datasetLabel(datasets, area)}
            onRemove={() => setAreas(areas.filter((other) => other !== area))}
          >
            <span className="py-1.5 pl-3 font-semibold">{datasetLabel(datasets, area)}</span>
          </Chip>
        ))}
        {unused.length > 0 && areas.length < MOST_GROUPS && (
          <Listbox
            value={null}
            onChange={(id: string | null) =>
              setAreas([...areas, ...unused.filter((dataset) => dataset.id === id)])
            }
          >
            <ListboxButton data-add className={buttonClasses('outline')}>
              <PlusIcon className="size-4" />
              {m.area()}
            </ListboxButton>
            <DatasetOptions datasets={unused} />
          </Listbox>
        )}
      </Heading>
    )
  }
  return (
    <Heading>
      <TypesMenu />
      <span>{m.heading_in()}</span>
      <DatasetMenu />
      <span>{m.heading_compared()}</span>
      {groups.map((filters, at) => (
        <Chip
          key={at}
          name={filtersLabel(filters)}
          onRemove={() => setGroups(groups.filter((_, i) => i !== at))}
        >
          <span className="py-1.5 pl-3">
            <GroupText filters={filters} />
          </span>
        </Chip>
      ))}
      {groups.length < MOST_GROUPS && (
        <FilterPopover label={m.group_add()}>
          {(close) => (
            <AddFilter
              selection={{ ...selection, filters: [] }}
              onApply={(filter) => {
                // Several values are several groups: that is what a comparison is for.
                const added =
                  filter.kind === 'in'
                    ? filter.values.map((value) => [{ ...filter, values: [value] }])
                    : [[filter]]
                setGroups([...groups, ...added])
                close()
              }}
            />
          )}
        </FilterPopover>
      )}
    </Heading>
  )
}

const GroupText = ({ filters }: { filters: Filter[] }) =>
  filters.map((filter, at) => (
    <span key={at}>
      {at > 0 && ' + '}
      <FilterText filter={filter} />
    </span>
  ))

const Compare = () => {
  const { selection, update } = useAnalysis()
  const { groups, isLoading } = useGroups()
  const { byArea, areas, datasets, start } = useAreas()

  /** `track` is enough if all groups are about `highway`. */
  const key = groups[0]?.[0]?.key
  const sameKey = groups.every(
    ([first, ...more]) => more.length === 0 && first?.kind === 'in' && first.key === key,
  )
  const subjects: Subject[] = byArea
    ? areas.map((area) => {
        const name = datasetLabel(datasets, area)
        return {
          id: area.id,
          label: <span className="text-base font-semibold">{name}</span>,
          short: name,
          selection: { ...selection, dataset: area.id },
          about: (sentence) => m.about_area({ area: name, sentence }),
          versus: (share) => m.versus_area({ area: name, share }),
        }
      })
    : groups.map((filters) => {
        const name = filtersLabel(filters)
        return {
          id: name,
          label: <GroupText filters={filters} />,
          short: sameKey ? valueLabel(filters[0]?.values[0] ?? '') : name,
          selection: { ...selection, filters },
          about: (sentence) => sentence,
          versus: (share) => m.versus_group({ group: name, share }),
        }
      })

  return (
    <section aria-label={m.view_compare()} className={twJoin(cardClasses, 'space-y-4 p-4 sm:p-5')}>
      {datasets.length > 1 && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-slate-600">
          {m.compare_by()}
          <Segmented
            label={m.compare_by()}
            options={[
              { value: 'tags', label: m.tags() },
              { value: 'areas', label: m.areas() },
            ]}
            selected={byArea ? 'areas' : 'tags'}
            onSelect={(mode) => (mode === 'areas' ? start() : update({ areas: undefined }))}
          />
        </div>
      )}
      {!byArea && isLoading ? (
        <p className="text-slate-600">{m.loading()}</p>
      ) : subjects.length === 0 ? (
        <p className="text-slate-600">{byArea ? m.compare_no_areas() : m.compare_no_groups()}</p>
      ) : (
        <Comparison
          key={subjects.map(({ id }) => id).join('\n')}
          subjects={subjects}
          shaded={!byArea}
        />
      )}
    </section>
  )
}
