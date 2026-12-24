import type { WikiEntry } from '@/api/schemas'
import { getLocale } from '@/paraglide/runtime'

/** The page in the reader's language, or the English one while that has no description. */
export const wikiPage = (entry: WikiEntry) => {
  const own = getLocale() === 'de' ? entry.de : entry.en
  return own?.description ? own : entry.en?.description ? entry.en : (own ?? entry.en ?? entry.de)
}

export const wikiUrl = (title: string) =>
  `https://wiki.openstreetmap.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_')).replaceAll('%3A', ':').replaceAll('%2F', '/')}`

/** Statuses that tell a mapper not to use a tag. */
export const isDiscouraged = ({ status }: WikiEntry) =>
  ['deprecated', 'obsolete', 'discardable', 'abandoned', 'rejected'].includes(status ?? '')
