/**
 * The answer to the current question only. Queries keep the previous answer while they load, which is
 * fine for a dimmed list, but would put an old number into a new sentence.
 */
export const fresh = <T>(query: { data: T | undefined; isPlaceholderData: boolean }) =>
  query.isPlaceholderData ? undefined : query.data
