import type { ErrorComponentProps } from '@tanstack/react-router'
import * as m from '@/paraglide/messages'

export const LoadError = ({ error }: ErrorComponentProps) => (
  <main className="mx-auto max-w-xl p-8 text-slate-800">
    <h1 className="text-xl font-semibold">{m.load_error_title()}</h1>
    <p className="mt-2">{m.load_error_body()}</p>
    <pre className="mt-4 rounded-lg bg-slate-100 p-3 text-sm whitespace-pre-wrap">
      {error instanceof Error ? error.message : String(error)}
    </pre>
  </main>
)
