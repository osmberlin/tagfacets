import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { twJoin } from 'tailwind-merge'
import { keysQuery, type Selection } from '@/api/queries'
import * as m from '@/paraglide/messages'
import { inputClasses } from '@/shared/classes'
import { formatCount } from '@/shared/format'

type Props = { selection: Selection; onSelect: (key: string) => void }

/** Search field over the keys of the selected objects, most frequent first. */
export const KeyList = ({ selection, onSelect }: Props) => {
  const [text, setText] = useState('')
  const queryClient = useQueryClient()
  const query = keysQuery(selection, { limit: 50, text })
  const { data, error, isPlaceholderData } = useQuery(query)
  const keys = data?.keys ?? []

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        // The list may still show the answer to an earlier text.
        void queryClient.fetchQuery(query).then((found) => {
          if (found.keys[0]) onSelect(found.keys[0].key)
        })
      }}
    >
      <input
        type="search"
        autoFocus
        aria-label={m.key_search()}
        placeholder={m.key_search()}
        className={twJoin('form-input', inputClasses)}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {error && <p className="mt-2 text-sm text-red-700">{error.message}</p>}
      <ul className={twJoin('mt-2 max-h-72 overflow-y-auto', isPlaceholderData && 'opacity-50')}>
        {keys.map(({ key, count }) => (
          <li key={key}>
            <button
              type="button"
              onClick={() => onSelect(key)}
              className="flex w-full cursor-pointer justify-between gap-3 rounded-md px-2 py-1.5 text-left text-sm hover:bg-blue-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-700"
            >
              <span className="min-w-0 truncate font-mono">{key}</span>
              <span className="text-slate-600 tabular-nums">{formatCount(count)}</span>
            </button>
          </li>
        ))}
        {data && keys.length === 0 && (
          <li className="px-2 py-1.5 text-sm text-slate-600">{m.nothing_found()}</li>
        )}
      </ul>
    </form>
  )
}
