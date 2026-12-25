import { createContext, use } from 'react'

export const SearchContext = createContext<{ open: () => void }>({ open: () => {} })
export const useSearchDialog = () => use(SearchContext)

export const SHORTCUT = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘K' : 'Ctrl K'
