import * as m from '@/paraglide/messages'

export const SiteFooter = () => (
  <footer className="mx-auto max-w-7xl px-4 py-8 text-sm text-zinc-600 sm:px-6">
    <p>
      {m.footer_data()}{' '}
      <a className="underline" href="https://www.openstreetmap.org/copyright">
        © OpenStreetMap contributors, ODbL
      </a>
    </p>
  </footer>
)
