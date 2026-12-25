import type { QueryClient } from '@tanstack/react-query'
import { createRootRouteWithContext, Outlet, redirect } from '@tanstack/react-router'
import { analysisSearch } from '@/analysis/analysis-search'
import { startQueries } from '@/analysis/page-queries'
import { datasetsQuery } from '@/api/queries'
import { LoadError } from '@/layout/load-error'
import { NotFound } from '@/layout/not-found'
import { SearchProvider } from '@/search/search-provider'

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  validateSearch: analysisSearch,
  beforeLoad: ({ location: { pathname, searchStr, hash } }) => {
    if (pathname.length <= 1 || !pathname.endsWith('/')) return
    const stripped = pathname.replace(/\/+$/, '') || '/'
    throw redirect({ href: `${stripped}${searchStr}${hash ? `#${hash}` : ''}`, replace: true })
  },
  loaderDeps: ({ search }) => search,
  loader: ({ context: { queryClient }, deps, cause, location }) => {
    // Later the page itself asks, and knows how long its lists have become.
    if (cause === 'enter') startQueries(queryClient, location.pathname, deps)
    return queryClient.ensureQueryData(datasetsQuery)
  },
  component: () => (
    <SearchProvider>
      <Outlet />
    </SearchProvider>
  ),
  errorComponent: LoadError,
  notFoundComponent: NotFound,
})
