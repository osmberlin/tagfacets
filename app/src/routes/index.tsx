import { createFileRoute } from '@tanstack/react-router'
import { AnalysisPage } from '@/analysis/analysis-page'
import { analysisSearch } from '@/analysis/analysis-search'
import { startQueries } from '@/analysis/page-queries'
import { datasetsQuery } from '@/api/queries'

export const Route = createFileRoute('/')({
  validateSearch: analysisSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ context: { queryClient }, deps, cause }) => {
    // Later the page itself asks, and knows how long its lists have become.
    if (cause === 'enter') startQueries(queryClient, deps)
    return queryClient.ensureQueryData(datasetsQuery)
  },
  component: AnalysisPage,
})
