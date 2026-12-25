import { createFileRoute } from '@tanstack/react-router'
import { BrowsePage } from '@/browse/browse-page'

export const Route = createFileRoute('/browse')({ component: BrowsePage })
