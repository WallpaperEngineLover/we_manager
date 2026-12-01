import { useCallback, useState } from 'react'

export function useBusy() {
  const [busy, setBusy] = useState(false)

  const run = useCallback(async (work: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await work()
    } finally {
      setBusy(false)
    }
  }, [])

  return [busy, run] as const
}
