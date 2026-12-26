import type { QueryClient } from '@tanstack/react-query'

const versions = new WeakMap<QueryClient, string>()

/**
 * Remember which version of the data an answer comes from. The server takes over new data while pages are
 * open. The first answer from it makes all older ones outdated, so that a page never mixes the two.
 */
export const noteVersion = (client: QueryClient, version: string | null) => {
  if (!version) return
  const known = versions.get(client)
  versions.set(client, version)
  if (known === undefined || known === version) return
  // Later, so that the answer that brought the news is stored by then. If it is a late one from before the
  // update, it is outdated too.
  setTimeout(() => client.invalidateQueries({ predicate: isOwn }))
}

/** Taginfo has its own data and its own time to keep it. */
const isOwn = ({ queryKey }: { queryKey: readonly unknown[] }) =>
  queryKey[0] !== 'taginfo-chronology'
