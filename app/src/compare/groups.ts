import { readFilters, writeFilters } from '@/analysis/selection'
import type { Filter } from '@/filter/filter'

/** More columns than this no longer fit side by side. */
export const MOST_GROUPS = 6

/** The same group twice would only take away space. */
const different = (groups: string[][]) =>
  [...new Map(groups.map((group) => [JSON.stringify(group), group])).values()].filter(
    (group) => group.length > 0,
  )

export const readGroups = (texts: string[][]) =>
  different(texts.map((group) => writeFilters(readFilters(group)) ?? []))
    .slice(0, MOST_GROUPS)
    .map(readFilters)

/** For the URL. With too many groups, the newest ones stay. */
export const writeGroups = (groups: Filter[][]) =>
  different(groups.map((group) => writeFilters(group) ?? [])).slice(-MOST_GROUPS)
