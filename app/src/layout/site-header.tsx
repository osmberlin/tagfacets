import { Menu, MenuButton, MenuItem, MenuItems } from '@headlessui/react'
import { GlobeAltIcon, MagnifyingGlassIcon } from '@heroicons/react/20/solid'
import { Link } from '@tanstack/react-router'
import { twMerge } from 'tailwind-merge'
import * as m from '@/paraglide/messages'
import { getLocale, locales, setLocale } from '@/paraglide/runtime'
import { SHORTCUT, useSearchDialog } from '@/search/search-context'
import { buttonClasses } from '@/shared/button'
import { popoverClasses } from '@/shared/classes'
import { ExperimentBar } from './experiment'
import { Logo } from './logo'

type Props = {
  search?: boolean
  /** The start page has a longer text about the experiment instead. */
  experiment?: boolean
}

export const SiteHeader = ({ search = true, experiment = true }: Props) => (
  <>
    {experiment && <ExperimentBar />}
    <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:gap-6 sm:px-6">
      <Link
        to="/"
        search={({ dataset, types }) => ({ dataset, types })}
        className="rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600"
      >
        <Logo />
      </Link>
      <div className="flex flex-1 justify-end sm:justify-center">{search && <SearchButton />}</div>
      <LanguageMenu />
    </header>
  </>
)

const SearchButton = () => {
  const { open } = useSearchDialog()
  return (
    <button
      type="button"
      onClick={open}
      aria-label={m.search_open()}
      className="flex h-10 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-left text-slate-600 hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-blue-600 sm:w-full sm:max-w-2xl sm:bg-slate-100"
    >
      <MagnifyingGlassIcon className="size-5" />
      <span className="hidden flex-1 truncate text-sm sm:block">{m.search_open()}</span>
      <kbd className="hidden rounded-sm bg-white px-1.5 py-0.5 font-mono text-xs ring-1 ring-slate-300 md:block">
        {SHORTCUT}
      </kbd>
    </button>
  )
}

/** Each language in its own words, so that people find theirs. */
const languageName = (locale: string) =>
  new Intl.DisplayNames(locale, { type: 'language' }).of(locale) ?? locale

const LanguageMenu = () => (
  <Menu>
    <MenuButton aria-label={m.language_label()} className={buttonClasses('quiet')}>
      <GlobeAltIcon className="size-5" />
      {getLocale().toUpperCase()}
    </MenuButton>
    <MenuItems anchor="bottom end" className={twMerge(popoverClasses, 'p-1')}>
      {locales.map((locale) => (
        <MenuItem key={locale}>
          <button
            type="button"
            lang={locale}
            aria-current={locale === getLocale()}
            onClick={() => void setLocale(locale)}
            className="block w-full cursor-pointer rounded-lg px-3 py-2 text-left text-sm aria-current:font-semibold data-focus:bg-blue-50"
          >
            {languageName(locale)}
          </button>
        </MenuItem>
      ))}
    </MenuItems>
  </Menu>
)
