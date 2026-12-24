import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { keysQuery, type Selection } from '@/api/queries'
import * as m from '@/paraglide/messages'
import { formatCount } from '@/shared/format'

type Props = { selection: Selection; onSelect: (key: string) => void }

/** Search field over the keys of the selected objects, most frequent first. */
export const KeyList = ({ selection, onSelect }: Props) => {
  const [text, setText] = useState('')
  const { data, error } = useQuery(keysQuery(selection, { limit: 50, text }))
  const keys = data?.keys ?? []

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (keys[0]) onSelect(keys[0].key)
      }}
    >
      <input
        type="search"
        autoFocus
        aria-label={m.key_search()}
        placeholder={m.key_search()}
        className="form-input block w-full rounded-md border-zinc-300 text-sm focus:border-blue-700 focus:ring-blue-700"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {error && <p className="mt-2 text-sm text-red-700">{error.message}</p>}
      <ul className="mt-2 max-h-72 overflow-y-auto">
        {keys.map(({ key, count }) => (
          <li key={key}>
            <button
              type="button"
              onClick={() => onSelect(key)}
              className="flex w-full cursor-pointer justify-between gap-3 rounded-md px-2 py-1.5 text-left text-sm hover:bg-blue-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-700"
            >
              <span className="min-w-0 truncate font-mono">{key}</span>
              <span className="text-zinc-600 tabular-nums">{formatCount(count)}</span>
            </button>
          </li>
        ))}
        {data && keys.length === 0 && (
          <li className="px-2 py-1.5 text-sm text-zinc-600">{m.nothing_found()}</li>
        )}
      </ul>
    </form>
  )
}
