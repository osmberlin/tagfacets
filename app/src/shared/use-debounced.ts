import { useEffect, useState } from 'react'

/** The value once it has stopped changing for a moment. */
export const useDebounced = <T>(value: T, milliseconds = 120) => {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), milliseconds)
    return () => clearTimeout(timer)
  }, [value, milliseconds])
  return settled
}
