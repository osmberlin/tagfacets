import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { keysQuery } from '@/api/queries'
import * as m from '@/paraglide/messages'
import { Button } from '@/shared/button'
import { formatCount } from '@/shared/format'
import { BarTable } from './bar-table'
import { ErrorNote, Panel } from './panel'
import { useAnalysis } from './use-analysis'

const STEP = 25

/** Which keys the selected objects carry. A click splits by that key. */
export const KeysPanel = () => {
  const { selection, update } = useAnalysis()
  const [limit, setLimit] = useState(STEP)
  const { data, error, isPlaceholderData } = useQuery(keysQuery(selection, { limit }))

  return (
    <Panel title={m.keys_title()} stale={isPlaceholderData}>
      {error && <ErrorNote error={error} />}
      {data && (
        <>
          <p className="mb-3 text-sm text-zinc-700">
            {m.keys_sentence({ distinct: formatCount(data.distinct) })}
          </p>
          <BarTable
            caption={m.keys_title()}
            labelHeading={m.key_heading()}
            countHeading={m.count_heading()}
            total={data.total}
            rows={data.keys.map(({ key, count }) => ({
              id: key,
              label: key,
              count,
              action: {
                title: m.keys_split({ key }),
                run: () => update({ by: key, cross: undefined, items: undefined }),
              },
            }))}
          />
          {data.distinct > data.keys.length && (
            <Button look="quiet" className="mt-2" onClick={() => setLimit(limit * 2)}>
              {m.show_more()}
            </Button>
          )}
        </>
      )}
    </Panel>
  )
}
