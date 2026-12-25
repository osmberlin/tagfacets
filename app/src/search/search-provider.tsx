import { useEffect, useState } from 'react'
import { useDataset } from '@/analysis/use-analysis'
import { SearchContext } from './search-context'
import { SearchDialog } from './search-dialog'

/** One search for the whole app, open from the header, the start page and with the keyboard. */
export const SearchProvider = ({ children }: { children: React.ReactNode }) => {
  const [isOpen, setOpen] = useState(false)
  const { dataset } = useDataset()
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'k' || !(event.metaKey || event.ctrlKey)) return
      event.preventDefault()
      setOpen(true)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])
  return (
    <SearchContext value={{ open: () => setOpen(true) }}>
      {children}
      {dataset && isOpen && <SearchDialog close={() => setOpen(false)} />}
    </SearchContext>
  )
}
