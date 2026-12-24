import { twJoin } from 'tailwind-merge'
import * as m from '@/paraglide/messages'

type Props = {
  title: string
  controls?: React.ReactNode
  /** The content still belongs to the previous question. */
  stale?: boolean
  children: React.ReactNode
}

export const Panel = ({ title, controls, stale, children }: Props) => (
  <section className="rounded-xl bg-white p-4 shadow-xs ring-1 ring-zinc-200">
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <h2 className="mr-auto text-base font-semibold">{title}</h2>
      {controls}
    </div>
    <div className={twJoin('transition-opacity', stale && 'opacity-50')}>{children}</div>
  </section>
)

export const ErrorNote = ({ error }: { error: Error }) => (
  <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">
    {m.query_error()} {error.message}
  </p>
)
