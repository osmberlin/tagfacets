import { useDataset } from '@/analysis/use-analysis'
import * as m from '@/paraglide/messages'
import { formatDay } from '@/shared/format'
import { REPOSITORY } from './experiment'

export const SiteFooter = () => {
  const { dataset } = useDataset()
  return (
    <footer className="border-t border-slate-200 px-4 py-5 text-center text-xs text-pretty text-slate-600 sm:px-6">
      <p>
        {m.footer_data()}{' '}
        <a className="underline" href="https://www.openstreetmap.org/copyright">
          © OpenStreetMap contributors, ODbL
        </a>
        {dataset?.timestamp != null && `, ${m.footer_date({ date: formatDay(dataset.timestamp) })}`}
        {'. '}
        {m.footer_wiki()}{' '}
        <a className="underline" href="https://wiki.openstreetmap.org/wiki/Wiki_content_license">
          OpenStreetMap Wiki, CC BY-SA 2.0
        </a>{' '}
        {m.footer_taginfo()}{' '}
        <a className="underline" href="https://taginfo.openstreetmap.org">
          Taginfo
        </a>
        .
      </p>
      <p className="mt-1.5">
        {m.footer_privacy()}{' '}
        <a className="underline" href="https://www.osm-verkehrswende.org/contact">
          {m.footer_imprint()}
        </a>
        {' · '}
        <a className="underline" href={REPOSITORY}>
          {m.footer_code()}
        </a>
      </p>
    </footer>
  )
}
