import { useState } from 'react'

/** Longest list the API returns. */
const MAX = 1000

/** Length of a list that can grow. `more` is `undefined` at the maximum. */
export const useLimit = (start: number) => {
  const [limit, setLimit] = useState(start)
  return { limit, more: limit < MAX ? () => setLimit(Math.min(limit * 2, MAX)) : undefined }
}
