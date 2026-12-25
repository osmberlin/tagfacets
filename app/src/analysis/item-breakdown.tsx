import { useQuery } from '@tanstack/react-query'
import { itemsQuery, type Selection } from '@/api/queries'
import * as m from '@/paraglide/messages'
import { formatCount, formatShare } from '@/shared/format'
import { BarResult } from './bar-result'
import { ErrorNote } from './panel'
import { shareSentence, withinKeySentence } from './share-sentence'
import { useAnalysis } from './use-analysis'

type Props = { selection: Selection; by: string; limit: number; more: (() => void) | undefined }

/** Splits values like `DE:240,1022-10` into their items and counts each item on its own. */
export const ItemBreakdown = ({ selection, by, limit, more }: Props) => {
  const { addFilter } = useAnalysis()
  const { data, error, isPlaceholderData } = useQuery(itemsQuery(selection, { key: by, limit }))
  if (error) return <ErrorNote error={error} />
  if (!data) return null

  const { total, missing, distinct } = data
  return (
    <BarResult
      sentence={
        data.unknown_keys.includes(by)
          ? m.unknown_keys({ keys: by })
          : m.items_sentence({
              total: formatCount(total),
              key: by,
              count: formatCount(total - missing),
              share: formatShare(total - missing, total),
              n: distinct,
              distinct: formatCount(distinct),
            })
      }
      stale={isPlaceholderData}
      listed={data.items.length}
      distinct={distinct}
      more={more}
      caption={m.split_by({ key: by })}
      labelHeading={m.item_heading()}
      countHeading={m.count_heading()}
      total={total}
      rows={data.items.map(({ value, count }) => ({
        id: value,
        label: value,
        count,
        explanation: [
          shareSentence({ selection, total, count, has: [{ key: by, kind: 'item', value }] }),
          ...(missing === 0 ? [] : [withinKeySentence(by, count, total - missing)]),
        ],
        action: {
          title: m.item_title({ key: by, item: value }),
          run: () => addFilter({ key: by, kind: 'item', values: [value] }),
        },
      }))}
    />
  )
}
