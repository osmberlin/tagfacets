import { createFileRoute } from '@tanstack/react-router'
import { ComparePage } from '@/compare/compare-page'

export const Route = createFileRoute('/compare')({ component: ComparePage })
