import { useEffect, useRef, useState } from 'react'
import { useStableCallback } from './useStableCallback'

export function usePromptHost<Args extends unknown[], Result, Data>(
  register: (opener: ((...args: Args) => Promise<Result | null>) | null) => void,
  prepare: (...args: Args) => Data
) {
  const [pending, setPending] = useState<Data | null>(null)
  const resolver = useRef<((result: Result | null) => void) | null>(null)
  const registerOpener = useStableCallback(register)
  const prepareData = useStableCallback(prepare)

  useEffect(() => {
    registerOpener((...args) => new Promise((resolve) => {
      resolver.current?.(null)
      resolver.current = resolve
      setPending(prepareData(...args))
    }))
    return () => {
      registerOpener(null)
      resolver.current?.(null)
      resolver.current = null
    }
  }, [registerOpener, prepareData])

  function finish(result: Result | null): void {
    const answer = resolver.current
    resolver.current = null
    answer?.(result)
    setPending(null)
  }

  return { pending, finish }
}
