export type ShareList = {
  /** Whether the answer is here. */
  loaded: boolean
  total: number
  /** Whether `counts` holds every entry there is. */
  complete: boolean
  counts: Map<string, number>
}

/** The entries of all lists by their highest share in any of them, so that small groups count too. */
export const rank = (lists: ShareList[], hidden: Set<string> = new Set()) => {
  const best = new Map<string, number>()
  for (const { total, counts } of lists) {
    for (const [id, count] of counts) {
      if (!hidden.has(id)) best.set(id, Math.max(best.get(id) ?? 0, count / total))
    }
  }
  return [...best].toSorted(([, a], [, b]) => b - a).map(([id]) => id)
}
