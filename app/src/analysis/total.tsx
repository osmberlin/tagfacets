import { ArrowTopRightOnSquareIcon } from '@heroicons/react/16/solid'
import { useQuery } from '@tanstack/react-query'
import { countQuery } from '@/api/queries'
import { objectTypes } from '@/api/schemas'
import { overpassUrl } from '@/filter/overpass'
import { typeLabel } from '@/filter/type-label'
import * as m from '@/paraglide/messages'
import { buttonClasses } from '@/shared/button'
import { formatCount } from '@/shared/format'
import { ErrorNote } from './panel'
import { useAnalysis } from './use-analysis'

/** The number of selected objects, in one sentence. */
export const Total = () => {
  const { selection } = useAnalysis()
  const { data, error, isPlaceholderData } = useQuery(countQuery(selection))
  if (error) return <ErrorNote error={error} />

  const { filters, types } = selection
  const perType = objectTypes.filter((type) => data && data.by_type[type] > 0)
  return (
    <section
      aria-label={m.total_title()}
      aria-live="polite"
      className={`flex flex-wrap items-baseline gap-x-4 gap-y-1 ${isPlaceholderData ? 'opacity-50' : ''}`}
    >
      <p>
        <strong className="text-4xl font-semibold tracking-tight">
          {data ? formatCount(data.total) : '…'}
        </strong>{' '}
        <span className="text-lg text-zinc-700">
          {filters.length === 0
            ? m.total_all()
            : m.total_matching({ n: data?.total ?? 0, count: filters.length })}
        </span>
      </p>
      <p className="text-sm text-zinc-600">
        {data &&
          perType
            .map((type) => `${formatCount(data.by_type[type])} ${typeLabel(type)}`)
            .join(' · ')}
      </p>
      {data && data.unknown_keys.length > 0 && (
        <p className="text-sm text-amber-800">
          {m.unknown_keys({ keys: data.unknown_keys.join(', ') })}
        </p>
      )}
      {filters.length > 0 && (
        <a
          href={overpassUrl(filters, types)}
          target="_blank"
          rel="noreferrer"
          className={`${buttonClasses('quiet')} ml-auto`}
        >
          {m.show_on_map()}
          <ArrowTopRightOnSquareIcon className="size-4" />
        </a>
      )}
    </section>
  )
}
