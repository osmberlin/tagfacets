import { ArrowTopRightOnSquareIcon } from '@heroicons/react/16/solid'
import { useQuery } from '@tanstack/react-query'
import { docsQuery } from '@/api/queries'
import * as m from '@/paraglide/messages'
import { formatCount } from '@/shared/format'
import { StatusBadge } from './status-badge'
import { wikiPage, wikiUrl } from './wiki-page'

/** What the wiki says about a key, in one line. Shows nothing for undocumented keys. */
export const KeyDocs = ({ name }: { name: string }) => {
  const { data } = useQuery(docsQuery(name))
  const page = data?.key && wikiPage(data.key)
  if (!data?.key || !page) return null
  return (
    <p className="mb-2 text-sm text-zinc-600">
      <span className="font-mono font-medium text-zinc-800">{name}</span>{' '}
      {data.key.status && <StatusBadge entry={data.key} />} {page.description}{' '}
      {data.key.projects > 0 && m.used_by_projects({ count: formatCount(data.key.projects) })}{' '}
      <a
        href={wikiUrl(page.title)}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 text-blue-700 underline"
      >
        {m.wiki_link()}
        <ArrowTopRightOnSquareIcon className="size-3.5" />
      </a>
    </p>
  )
}
