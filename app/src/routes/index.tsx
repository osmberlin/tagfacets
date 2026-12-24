import { createFileRoute } from '@tanstack/react-router'
import { AnalysisPage } from '@/analysis/analysis-page'
import { analysisSearch } from '@/analysis/analysis-search'
import { datasetsQuery } from '@/api/queries'

export const Route = createFileRoute('/')({
  validateSearch: analysisSearch,
  loader: ({ context }) => context.queryClient.ensureQueryData(datasetsQuery),
  component: AnalysisPage,
})
