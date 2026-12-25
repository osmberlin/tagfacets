import { useQuery } from '@tanstack/react-query'
import { breakdownQuery, docsQuery, type Selection } from '@/api/queries'
import type { WikiEntry } from '@/api/schemas'
import { valueLabel } from '@/filter/describe-filter'
import * as m from '@/paraglide/messages'
import { counted, formatCount, formatShare } from '@/shared/format'
import { StatusBadge } from '@/wiki/status-badge'
import { isDiscouraged, wikiPage } from '@/wiki/wiki-page'
import { BarResult } from './bar-result'
import type { BarRow } from './bar-table'
import { ErrorNote } from './panel'
import { shareSentence, type Trait, withinKeySentence } from './share-sentence'
import { useAnalysis } from './use-analysis'

const noteOn = (entry?: WikiEntry) => {
  if (!entry) return undefined
  return {
    badge: isDiscouraged(entry) && <StatusBadge entry={entry} />,
    description: wikiPage(entry)?.description,
  }
}

type Props = { selection: Selection; by: string; limit: number; more: (() => void) | undefined }

export const Breakdown = ({ selection, by, limit, more }: Props) => {
  const { addFilter } = useAnalysis()
  const { data, error, isPlaceholderData } = useQuery(breakdownQuery(selection, { key: by, limit }))
  const docs = useQuery(docsQuery(by)).data?.values
  if (error) return <ErrorNote error={error} />
  if (!data) return null

  const { total, missing, other, distinct } = data
  const read = (count: number, trait: Trait) => {
    const sentence = shareSentence({ selection, total, count, has: [trait] })
    return missing === 0 || trait.kind === 'missing'
      ? [sentence]
      : [sentence, withinKeySentence(by, count, total - missing)]
  }
  const rows: BarRow[] = data.values.map(({ value, count }) => ({
    id: `=${value}`,
    label: valueLabel(value),
    count,
    explanation: read(count, { key: by, kind: 'in', value }),
    ...noteOn(docs?.[value]),
    action: {
      title: m.add_filter_title({ filter: `${by}=${value}` }),
      run: () => addFilter({ key: by, kind: 'in', values: [value] }),
    },
  }))
  if (other > 0) {
    const label = m.other_values(counted(distinct - data.values.length))
    rows.push({
      id: 'other',
      label,
      count: other,
      explanation: read(other, { key: by, kind: 'rest' }),
      muted: true,
    })
  }
  rows.push({
    id: 'missing',
    label: m.without_key({ key: by }),
    count: missing,
    explanation: read(missing, { key: by, kind: 'missing' }),
    muted: true,
    action:
      missing === 0
        ? undefined
        : {
            title: m.without_key_title({ key: by }),
            run: () => addFilter({ key: by, kind: 'missing', values: [] }),
          },
  })

  return (
    <BarResult
      sentence={
        data.unknown_keys.includes(by)
          ? m.unknown_keys({ keys: by })
          : m.breakdown_sentence({
              total: formatCount(total),
              key: by,
              count: formatCount(total - missing),
              share: formatShare(total - missing, total),
              n: distinct,
              distinct: formatCount(distinct),
            })
      }
      stale={isPlaceholderData}
      listed={data.values.length}
      distinct={distinct}
      more={more}
      caption={m.split_by({ key: by })}
      labelHeading={m.value_heading()}
      countHeading={m.count_heading()}
      total={total}
      rows={rows}
    />
  )
}
