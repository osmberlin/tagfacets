import { BeakerIcon } from '@heroicons/react/20/solid'
import { useDataset } from '@/analysis/use-analysis'
import * as m from '@/paraglide/messages'
import { formatDay } from '@/shared/format'

export const REPOSITORY = 'https://github.com/osmberlin/tagfacets'

const useDay = () => {
  const { dataset } = useDataset()
  return dataset?.timestamp == null ? undefined : formatDay(dataset.timestamp)
}

const Feedback = () => (
  <a
    href={`${REPOSITORY}/issues`}
    className="font-semibold underline underline-offset-2 hover:text-amber-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700"
  >
    {m.experiment_feedback()}
  </a>
)

/** One line above every page: what this site is and how old its data is. */
export const ExperimentBar = () => {
  const day = useDay()
  return (
    <aside
      aria-label={m.experiment_label()}
      className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-center text-sm text-amber-950"
    >
      <BeakerIcon aria-hidden className="size-4 shrink-0 text-amber-700" />
      <strong className="font-semibold">{m.experiment_label()}</strong>
      {day && <span>{m.experiment_date({ date: day })}</span>}
      <Feedback />
    </aside>
  )
}

/** The start page says it in full. */
export const ExperimentCallout = () => {
  const day = useDay()
  return (
    <section
      aria-labelledby="experiment"
      className="flex max-w-3xl gap-3 rounded-xl bg-amber-50 p-4 text-amber-950 ring-1 ring-amber-200 sm:p-5"
    >
      <BeakerIcon aria-hidden className="mt-0.5 size-5 shrink-0 text-amber-700" />
      <div className="text-pretty">
        <h2 id="experiment" className="font-semibold">
          {m.experiment_title()}
        </h2>
        <p className="mt-1">
          {m.experiment_text()} {day && m.experiment_frozen({ date: day })}
        </p>
        <p className="mt-2">
          {m.experiment_question()} <Feedback />
        </p>
      </div>
    </section>
  )
}
