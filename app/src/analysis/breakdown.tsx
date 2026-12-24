import { useQuery } from '@tanstack/react-query'
import { breakdownQuery, docsQuery, type Selection } from '@/api/queries'
import type { WikiEntry } from '@/api/schemas'
import { valueLabel } from '@/filter/describe-filter'
import * as m from '@/paraglide/messages'
import { Button } from '@/shared/button'
import { formatCount, formatShare } from '@/shared/format'
import { StatusBadge } from '@/wiki/status-badge'
import { isDiscouraged, wikiPage } from '@/wiki/wiki-page'
import { type BarRow, BarTable } from './bar-table'
import { ErrorNote } from './panel'
import { useAnalysis } from './use-analysis'

const noteOn = (entry?: WikiEntry) => {
  if (!entry) return undefined
  const description = wikiPage(entry)?.description
  return (
    <span title={description}>
      {isDiscouraged(entry) && <StatusBadge entry={entry} />} {description}
    </span>
  )
}

type Props = { selection: Selection; by: string; limit: number; onMore: () => void }

export const Breakdown = ({ selection, by, limit, onMore }: Props) => {
  const { addFilter } = useAnalysis()
  const { data, error } = useQuery(breakdownQuery(selection, { key: by, limit }))
  const docs = useQuery(docsQuery(by)).data?.values
  if (error) return <ErrorNote error={error} />
  if (!data) return null

  const { total, missing, other, distinct } = data
  const rows: BarRow[] = data.values.map(({ value, count }) => ({
    id: `=${value}`,
    label: valueLabel(value),
    count,
    note: noteOn(docs?.[value]),
    action: {
      title: m.add_filter_title({ filter: `${by}=${value}` }),
      run: () => addFilter({ key: by, kind: 'in', values: [value] }),
    },
  }))
  if (other > 0) {
    const label = m.other_values({ count: formatCount(distinct - data.values.length) })
    rows.push({ id: 'other', label, count: other, muted: true })
  }
  rows.push({
    id: 'missing',
    label: m.without_key({ key: by }),
    count: missing,
    muted: true,
    action: {
      title: m.add_filter_title({ filter: `!${by}` }),
      run: () => addFilter({ key: by, kind: 'missing', values: [] }),
    },
  })

  return (
    <>
      <p className="mb-3 text-sm text-zinc-700">
        {m.breakdown_sentence({
          total: formatCount(total),
          key: by,
          count: formatCount(total - missing),
          share: formatShare(total - missing, total),
          distinct: formatCount(distinct),
        })}
      </p>
      <BarTable
        caption={m.split_by({ key: by })}
        labelHeading={m.value_heading()}
        countHeading={m.count_heading()}
        total={total}
        rows={rows}
      />
      {distinct > data.values.length && (
        <Button look="quiet" className="mt-2" onClick={onMore}>
          {m.show_more()}
        </Button>
      )}
    </>
  )
}
