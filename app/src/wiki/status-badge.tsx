import { twJoin } from 'tailwind-merge'
import type { WikiEntry } from '@/api/schemas'
import { isDiscouraged } from './wiki-page'

/** The approval status. It stays in English, because that is the term mappers know. */
export const StatusBadge = ({ entry }: { entry: WikiEntry }) => (
  <span
    className={twJoin(
      'rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap',
      isDiscouraged(entry) ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-700',
    )}
  >
    {entry.status}
  </span>
)
