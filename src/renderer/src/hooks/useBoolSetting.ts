import { useCallback, useMemo, useRef, useState } from 'react'
import { useStableCallback } from './useStableCallback'

export function useBoolSetting(save: (value: boolean) => Promise<unknown>, initial = false) {
  const [on, set] = useState(initial)
  const clicked = useRef(false)

  // the saved value was asked for before the click, it can arrive after it
  const load = useCallback((saved: boolean) => { if (!clicked.current) set(saved) }, [])

  const toggle = useStableCallback(async () => {
    clicked.current = true
    const next = !on
    set(next)
    await save(next)
  })

  return useMemo(() => ({ on, load, toggle }), [on, load, toggle])
}
