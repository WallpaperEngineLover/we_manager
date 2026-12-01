import { useEffect, useRef } from 'react'

// only a real change resets to page 1, not remounting
export function useResetPageOnChange(parts: unknown[], setPage: (page: number) => void): void {
  const key = JSON.stringify(parts)
  const last = useRef(key)
  useEffect(() => {
    if (last.current === key) return
    last.current = key
    setPage(1)
  }, [key, setPage])
}
