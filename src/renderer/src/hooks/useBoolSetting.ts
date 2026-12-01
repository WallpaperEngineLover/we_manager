import { useMemo, useState } from 'react'
import { useStableCallback } from './useStableCallback'

export function useBoolSetting(save: (value: boolean) => Promise<unknown>, initial = false) {
  const [on, set] = useState(initial)

  const toggle = useStableCallback(async () => {
    const next = !on
    set(next)
    await save(next)
  })

  return useMemo(() => ({ on, set, toggle }), [on, toggle])
}
