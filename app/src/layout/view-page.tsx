import { InformationCircleIcon } from '@heroicons/react/20/solid'
import {
  ArrowTrendingUpIcon,
  ChartBarIcon,
  TableCellsIcon,
  ViewColumnsIcon,
} from '@heroicons/react/24/outline'
import { Link } from '@tanstack/react-router'
import { twJoin } from 'tailwind-merge'
import { useAnalysis, useDataset } from '@/analysis/use-analysis'
import type { Dataset } from '@/api/schemas'
import { datasetLabel } from '@/dataset/region'
import * as m from '@/paraglide/messages'
import { buttonClasses } from '@/shared/button'
import { Intro, useIntro } from './intro'
import { SiteFooter } from './site-footer'
import { SiteHeader } from './site-header'

export const views = [
  { to: '/browse', label: m.view_browse, icon: ViewColumnsIcon },
  { to: '/table', label: m.view_table, icon: TableCellsIcon },
  { to: '/compare', label: m.view_compare, icon: ChartBarIcon },
  { to: '/history', label: m.view_history, icon: ArrowTrendingUpIcon },
] as const

type Props = {
  /** The question as a heading. Only rendered when the dataset is known, like the content. */
  heading: React.ComponentType
  intro: { id: string; title: string; text: string }
  content: React.ComponentType
}

/** The frame of the four views: the question, the way to the other views and the explanation. */
export const ViewPage = ({ heading: Heading, intro, content: Content }: Props) => {
  const { datasets, dataset, id } = useDataset()
  const { open, toggle } = useIntro(intro.id)
  if (!dataset) return <UnknownDataset id={id ?? ''} datasets={datasets} />
  return (
    <div className="flex min-h-dvh flex-col pb-16 md:pb-0">
      <SiteHeader />
      <div className="border-b border-slate-200 bg-white px-4 pt-4 sm:px-6 sm:pt-5">
        <Heading />
        <div className="flex items-end justify-end gap-x-7 pt-1 md:justify-between">
          <nav aria-label={m.views_label()} className="hidden gap-x-7 md:flex">
            {views.map(({ to, label, icon: Icon }) => (
              <Link
                key={to}
                to={to}
                search={true}
                className="flex h-11 items-center gap-2 border-b-3 border-transparent px-1 font-semibold text-slate-600 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600 aria-[current=page]:border-blue-600 aria-[current=page]:text-blue-700"
              >
                <Icon className="size-5" />
                {label()}
              </Link>
            ))}
          </nav>
          <button
            type="button"
            aria-expanded={open}
            onClick={toggle}
            className={twJoin(buttonClasses('quiet'), 'mb-1')}
          >
            <InformationCircleIcon className="size-5" />
            {m.intro_label()}
          </button>
        </div>
      </div>
      <main className="flex-1 space-y-5 p-4 sm:p-6">
        {open && <Intro title={intro.title} text={intro.text} close={toggle} />}
        <Ignored />
        <Content />
      </main>
      <SiteFooter />
      <nav
        aria-label={m.views_label()}
        className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-4 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {views.map(({ to, label, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            search={true}
            className="flex h-16 flex-col items-center justify-center gap-1 border-t-3 border-transparent text-xs font-semibold text-slate-600 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600 aria-[current=page]:border-blue-600 aria-[current=page]:text-blue-700"
          >
            <Icon className="size-5" />
            {label()}
          </Link>
        ))}
      </nav>
    </div>
  )
}

const Ignored = () => {
  const { ignored } = useAnalysis()
  if (ignored.length === 0) return null
  return (
    <p role="alert" className="rounded-lg bg-amber-50 p-4 text-amber-900">
      {m.ignored_parts({ parts: ignored.join(' · ') })}
    </p>
  )
}

export const UnknownDataset = ({ id, datasets }: { id: string; datasets: Dataset[] }) => (
  <>
    <SiteHeader search={false} />
    <main className="mx-auto max-w-xl p-8">
      <h1 className="text-xl font-semibold">{m.unknown_dataset({ id })}</h1>
      <p className="mt-2">{m.unknown_dataset_choose()}</p>
      <ul className="mt-2 list-disc pl-5">
        {datasets.map((dataset) => (
          <li key={dataset.id}>
            <Link
              to="."
              search={(before) => ({ ...before, dataset: dataset.id })}
              className="text-blue-700 underline"
            >
              {datasetLabel(datasets, dataset)}
            </Link>
          </li>
        ))}
      </ul>
    </main>
  </>
)
