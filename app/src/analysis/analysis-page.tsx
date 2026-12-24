import { SiteFooter } from '@/layout/site-footer'
import { SiteHeader } from '@/layout/site-header'
import { Examples } from './examples'
import { KeysPanel } from './keys-panel'
import { QuestionPanel } from './question-panel'
import { SplitPanel } from './split-panel'
import { Total } from './total'
import { useAnalysis } from './use-analysis'

export const AnalysisPage = () => {
  const { datasets, dataset, selection, search, update } = useAnalysis()
  const untouched = selection.filters.length === 0 && search.by === undefined

  return (
    <div className="min-h-dvh bg-zinc-50 text-zinc-900">
      <SiteHeader
        datasets={datasets}
        current={dataset}
        onSelect={(id) => update({ dataset: id })}
      />
      <main className="mx-auto grid max-w-7xl gap-6 px-4 py-6 sm:px-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-3">
          <QuestionPanel />
          <Total />
          {untouched && <Examples />}
        </div>
        <div className="min-w-0 lg:col-span-2">
          <SplitPanel />
        </div>
        <div className="min-w-0">
          <KeysPanel />
        </div>
      </main>
      <SiteFooter />
    </div>
  )
}
