import { Link } from '@tanstack/react-router'
import * as m from '@/paraglide/messages'
import type { AnalysisSearch } from './analysis-search'
import { useAnalysis } from './use-analysis'

const examples: { label: () => string; search: AnalysisSearch }[] = [
  { label: m.example_tracks, search: { filters: ['highway=track'], by: 'surface' } },
  {
    label: m.example_cycleways,
    search: { filters: ['highway=cycleway'], by: 'surface', cross: 'smoothness', cells: 'row' },
  },
  {
    label: m.example_signs,
    search: {
      filters: ['highway', 'traffic_sign'],
      types: ['way'],
      by: 'traffic_sign',
      items: true,
    },
  },
  {
    label: m.example_missing,
    search: { filters: ['highway=residential', '!maxspeed'], by: 'surface' },
  },
]

export const Examples = () => {
  const { dataset } = useAnalysis().selection
  return (
    <nav aria-label={m.examples_title()} className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-zinc-600">{m.examples_title()}</span>
      {examples.map(({ label, search }) => (
        <Link
          key={label()}
          to="/"
          search={{ dataset, ...search }}
          className="rounded-full bg-white px-3 py-1 text-blue-700 ring-1 ring-zinc-300 hover:bg-blue-50"
        >
          {label()}
        </Link>
      ))}
    </nav>
  )
}
