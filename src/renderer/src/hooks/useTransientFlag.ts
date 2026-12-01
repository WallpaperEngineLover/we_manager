import { useCallback, useEffect, useRef, useState } from 'react'

export function useTransientValue<T>(idle: T, ms: number) {
  const [value, setValue] = useState<T>(idle)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => { clearTimeout(timer.current) }, [])

  const set = useCallback((next: T) => {
    clearTimeout(timer.current)
    setValue(next)
  }, [])

  const flash = useCallback((next: T) => {
    clearTimeout(timer.current)
    setValue(next)
    timer.current = setTimeout(() => { setValue(idle) }, ms)
  }, [idle, ms])

  return [value, flash, set] as const
}

export function useTransientFlag(ms: number) {
  const [on, flash, set] = useTransientValue(false, ms)
  const raise = useCallback(() => { flash(true) }, [flash])
  return [on, raise, set] as const
}
