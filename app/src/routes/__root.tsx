import type { QueryClient } from '@tanstack/react-query'
import { createRootRouteWithContext, Outlet, redirect } from '@tanstack/react-router'
import { LoadError } from '@/layout/load-error'
import { NotFound } from '@/layout/not-found'

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  beforeLoad: ({ location: { pathname, searchStr, hash } }) => {
    if (pathname.length <= 1 || !pathname.endsWith('/')) return
    const stripped = pathname.replace(/\/+$/, '') || '/'
    throw redirect({ href: `${stripped}${searchStr}${hash ? `#${hash}` : ''}`, replace: true })
  },
  component: Outlet,
  errorComponent: LoadError,
  notFoundComponent: NotFound,
})
