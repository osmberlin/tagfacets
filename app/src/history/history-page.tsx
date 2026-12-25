import { useQuery } from '@tanstack/react-query'
import { twJoin } from 'tailwind-merge'
import { FIRST_ENTRIES } from '@/analysis/page-queries'
import { requiredKeys } from '@/analysis/selection'
import { useAnalysis, useDataset } from '@/analysis/use-analysis'
import { keysQuery } from '@/api/queries'
import { regionLabel, statesOf } from '@/dataset/region'
import { QuestionHeading } from '@/layout/heading'
import { ViewPage } from '@/layout/view-page'
import * as m from '@/paraglide/messages'
import { cardClasses } from '@/shared/classes'
import { ErrorNote } from '@/shared/feedback'
import { formatDay } from '@/shared/format'
import { StatesChart } from './states-chart'
import { Worldwide } from './worldwide'

export const HistoryPage = () => (
  <ViewPage
    heading={QuestionHeading}
    intro={{ id: 'history', title: m.intro_history_title(), text: m.intro_history_text() }}
    content={History}
  />
)

const History = () => {
  const { selection, search, dataset } = useAnalysis()
  const { datasets } = useDataset()
  const { data, error } = useQuery(keysQuery(selection, { limit: FIRST_ENTRIES }))
  const states = statesOf(datasets, dataset.region)
  const required = requiredKeys(selection.filters)
  const keys = (data?.keys ?? []).map(({ key }) => key).filter((key) => !required.has(key))
  const by = search.by ?? keys[0]

  return (
    <>
      {error && <ErrorNote error={error} />}
      <section aria-labelledby="states" className={twJoin(cardClasses, 'space-y-4 p-4 sm:p-5')}>
        {states.length > 1 && by !== undefined ? (
          <StatesChart
            key={`${by} ${JSON.stringify(selection)}`}
            states={states}
            by={by}
            keys={[...new Set([by, ...keys])].slice(0, 3)}
          />
        ) : (
          <>
            <h2 id="states" className="text-lg font-semibold">
              {m.states_title()}
            </h2>
            {states.length <= 1 && (
              <p className="max-w-3xl text-pretty text-slate-700">
                {m.states_only_one({
                  region: regionLabel(dataset.region),
                  date: dataset.timestamp === null ? '–' : formatDay(dataset.timestamp),
                })}
              </p>
            )}
          </>
        )}
      </section>
      <Worldwide by={by} />
    </>
  )
}
