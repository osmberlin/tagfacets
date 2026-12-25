import { useQuery } from '@tanstack/react-query'
import { keysQuery } from '@/api/queries'
import * as m from '@/paraglide/messages'
import { formatCount } from '@/shared/format'
import { BarResult } from './bar-result'
import { FIRST_KEYS } from './page-queries'
import { ErrorNote, Panel } from './panel'
import { shareSentence } from './share-sentence'
import { useAnalysis } from './use-analysis'
import { useLimit } from './use-limit'

/** Which keys the selected objects carry. A click splits by that key. */
export const KeysPanel = () => {
  const { selection, update } = useAnalysis()
  const { limit, more } = useLimit(FIRST_KEYS)
  const { data, error, isPlaceholderData } = useQuery(keysQuery(selection, { limit }))

  return (
    <Panel title={m.keys_title()}>
      {error && <ErrorNote error={error} />}
      {data && (
        <BarResult
          sentence={m.keys_sentence({ n: data.distinct, distinct: formatCount(data.distinct) })}
          stale={isPlaceholderData}
          listed={data.keys.length}
          distinct={data.distinct}
          more={more}
          caption={m.keys_title()}
          labelHeading={m.key_heading()}
          countHeading={m.count_heading()}
          total={data.total}
          rows={data.keys.map(({ key, count }) => ({
            id: key,
            label: key,
            count,
            explanation: [
              shareSentence({
                selection,
                total: data.total,
                count,
                has: [{ key, kind: 'exists' }],
              }),
            ],
            action: {
              title: m.keys_split({ key }),
              run: () => update({ by: key, cross: undefined, items: undefined }),
            },
          }))}
        />
      )}
    </Panel>
  )
}
