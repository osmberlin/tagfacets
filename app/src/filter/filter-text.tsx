import { TagText } from '@/shared/tag-text'
import { filterLabel, kindLabel, valuesLabel } from './describe-filter'
import type { Filter } from './filter'

/** A condition the way a chip shows it. */
export const FilterText = ({ filter }: { filter: Filter }) => {
  const { key, kind, values } = filter
  if (kind === 'exists') return <TagText name={key} />
  if (kind === 'missing') return <span className="italic">{filterLabel(filter)}</span>
  if (kind === 'in' && values.length === 1) return <TagText name={key} value={values[0]} />
  return (
    <>
      <TagText name={key} /> {kindLabel(kind)}{' '}
      <strong className="font-mono font-bold wrap-anywhere">{valuesLabel(filter)}</strong>
    </>
  )
}
