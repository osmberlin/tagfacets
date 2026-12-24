import { Link } from '@tanstack/react-router'
import type { Dataset } from '@/api/schemas'
import { SiteFooter } from '@/layout/site-footer'
import { SiteHeader } from '@/layout/site-header'
import * as m from '@/paraglide/messages'
import { Examples } from './examples'
import { KeysPanel } from './keys-panel'
import { QuestionPanel } from './question-panel'
import { SplitPanel } from './split-panel'
import { Total } from './total'
import { useAnalysis, useDataset } from './use-analysis'

export const AnalysisPage = () => {
  const { datasets, dataset, id } = useDataset()
  return (
    <div className="flex min-h-dvh flex-col bg-zinc-50 text-zinc-900">
      <SiteHeader datasets={datasets} current={dataset} />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
        {dataset ? <Analysis /> : <UnknownDataset id={id ?? ''} datasets={datasets} />}
      </main>
      <SiteFooter />
    </div>
  )
}

const Analysis = () => {
  const { selection, search, ignored } = useAnalysis()
  const untouched = selection.filters.length === 0 && search.by === undefined
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-3">
        {ignored.length > 0 && (
          <p role="alert" className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">
            {m.ignored_parts({ parts: ignored.join(' · ') })}
          </p>
        )}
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
    </div>
  )
}

const UnknownDataset = ({ id, datasets }: { id: string; datasets: Dataset[] }) => (
  <>
    <h1 className="text-xl font-semibold">{m.unknown_dataset({ id })}</h1>
    <p className="mt-2">{m.unknown_dataset_choose()}</p>
    <ul className="mt-2 list-disc pl-5">
      {datasets.map((dataset) => (
        <li key={dataset.id}>
          <Link
            to="/"
            search={(before) => ({ ...before, dataset: dataset.id })}
            className="text-blue-700 underline"
          >
            {dataset.id}
          </Link>
        </li>
      ))}
    </ul>
  </>
)
