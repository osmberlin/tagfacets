import * as m from '@/paraglide/messages'

export const SiteFooter = () => (
  <footer className="mx-auto max-w-7xl px-4 py-8 text-sm text-zinc-600 sm:px-6">
    <p>
      {m.footer_data()}{' '}
      <a className="underline" href="https://www.openstreetmap.org/copyright">
        © OpenStreetMap contributors, ODbL
      </a>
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
  </footer>
)
