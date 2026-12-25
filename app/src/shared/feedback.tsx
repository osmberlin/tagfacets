import { twJoin } from 'tailwind-merge'
import * as m from '@/paraglide/messages'
import { RichText } from './rich-text'

/** Dims numbers that still belong to the previous question. */
export const Stale = ({ when, children }: { when: boolean; children: React.ReactNode }) => (
  <div aria-busy={when} className={twJoin('transition-opacity', when && 'opacity-50')}>
    {children}
  </div>
)

export const ErrorNote = ({ error }: { error: Error }) => (
  <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">
    {m.query_error()} {error.message}
  </p>
)

type StatementProps = { text: string; id?: string; className?: string }

/** What a number means, in one full sentence. */
export const Statement = ({ text, id, className }: StatementProps) => (
  <p
    id={id}
    className={twJoin('rounded-lg bg-slate-100 px-4 py-3 text-pretty wrap-anywhere', className)}
  >
    <RichText text={text} />
  </p>
)
