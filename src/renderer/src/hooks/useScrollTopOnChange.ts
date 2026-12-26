import { useEffect, useRef, type RefObject } from 'react'

export function useScrollTopOnChange(container: RefObject<HTMLElement | null>, page: number): void {
  const previous = useRef(page)
  useEffect(() => {
    if (previous.current === page) return
    previous.current = page
    container.current?.scrollTo({ top: 0 })
  }, [page, container])
}
