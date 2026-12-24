import { Link, useNavigate } from '@tanstack/react-router'
import type { Dataset } from '@/api/schemas'
import * as m from '@/paraglide/messages'
import { getLocale, locales, setLocale } from '@/paraglide/runtime'
import { formatDay } from '@/shared/format'
import { Segmented } from '@/shared/segmented'

type Props = { datasets: Dataset[]; current: Dataset | undefined }

export const SiteHeader = ({ datasets, current }: Props) => {
  const navigate = useNavigate()
  const select = (dataset: string) =>
    void navigate({ to: '/', search: (before) => ({ ...before, dataset }), replace: true })
  return (
    <header className="border-b border-zinc-200 bg-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3 sm:px-6">
        <Link
          to="/"
          search={({ dataset }) => ({ dataset })}
          className="flex items-center gap-2 text-lg font-semibold text-zinc-900"
        >
          <img src="/favicon.svg" alt="" className="size-7" />
          tagfacets
        </Link>
        <p className="hidden text-sm text-zinc-600 md:block">{m.site_claim()}</p>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-zinc-600">
            {m.dataset_label()}
            <select
              className="cursor-pointer form-select rounded-md border-zinc-300 py-1.5 text-sm font-medium text-zinc-900 focus:border-blue-700 focus:ring-blue-700"
              value={current?.id ?? ''}
              onChange={(event) => select(event.target.value)}
            >
              {!current && <option value="">–</option>}
              {datasets.map(({ id, timestamp }) => (
                <option key={id} value={id}>
                  {timestamp === null ? id : `${id} (${formatDay(timestamp)})`}
                </option>
              ))}
            </select>
          </label>
          <Segmented
            label={m.language_label()}
            options={locales.map((locale) => ({ value: locale, label: locale.toUpperCase() }))}
            selected={[getLocale()]}
            onToggle={(locale) => void setLocale(locale)}
          />
        </div>
      </div>
    </header>
  )
}
