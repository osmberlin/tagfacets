import { useQuery } from '@tanstack/react-query'
import { itemsQuery, type Selection } from '@/api/queries'
import * as m from '@/paraglide/messages'
import { Button } from '@/shared/button'
import { formatCount, formatShare } from '@/shared/format'
import { BarTable } from './bar-table'
import { ErrorNote } from './panel'
import { useAnalysis } from './use-analysis'

type Props = { selection: Selection; by: string; limit: number; onMore: () => void }

/** Splits values like `DE:240,1022-10` into their items and counts each item on its own. */
export const ItemBreakdown = ({ selection, by, limit, onMore }: Props) => {
  const { addFilter } = useAnalysis()
  const { data, error } = useQuery(itemsQuery(selection, { key: by, limit }))
  if (error) return <ErrorNote error={error} />
  if (!data) return null

  const { total, missing, distinct } = data
  return (
    <>
      <p className="mb-3 text-sm text-zinc-700">
        {m.items_sentence({
          total: formatCount(total),
          key: by,
          count: formatCount(total - missing),
          share: formatShare(total - missing, total),
          distinct: formatCount(distinct),
        })}
      </p>
      <BarTable
        caption={m.split_by({ key: by })}
        labelHeading={m.item_heading()}
        countHeading={m.count_heading()}
        total={total}
        rows={data.items.map(({ value, count }) => ({
          id: value,
          label: value,
          count,
          action: {
            title: m.add_filter_title({ filter: `${by}^${value}` }),
            run: () => addFilter({ key: by, kind: 'item', values: [value] }),
          },
        }))}
      />
      {distinct > data.items.length && (
        <Button look="quiet" className="mt-2" onClick={onMore}>
          {m.show_more()}
        </Button>
      )}
    </>
  )
}
