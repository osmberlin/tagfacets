import { Link } from '@tanstack/react-router'
import * as m from '@/paraglide/messages'

export const NotFound = () => (
  <main className="mx-auto max-w-xl p-8 text-slate-800">
    <h1 className="text-xl font-semibold">{m.not_found_title()}</h1>
    <Link to="/" className="mt-2 inline-block text-blue-700 underline">
      {m.not_found_back()}
    </Link>
  </main>
)
