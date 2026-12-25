import { createFileRoute } from '@tanstack/react-router'
import { TablePage } from '@/table/table-page'

export const Route = createFileRoute('/table')({ component: TablePage })
