import { useCallback, useEffect, useRef, useState } from 'react'

export function createOpenable<T = undefined>(eventName: string) {
  function open(payload?: T): void {
    window.dispatchEvent(new CustomEvent(eventName, { detail: payload }))
  }

  function useOpened() {
    const [opened, setOpened] = useState<{ payload: T; id: number } | null>(null)
    const nextId = useRef(0)
    useEffect(() => {
      const show = (e: Event): void => { setOpened({ payload: (e as CustomEvent<T>).detail, id: nextId.current++ }) }
      window.addEventListener(eventName, show)
      return () => { window.removeEventListener(eventName, show) }
    }, [])
    const close = useCallback(() => { setOpened(null) }, [])
    return [opened, close] as const
  }

  return { open, useOpened }
}
