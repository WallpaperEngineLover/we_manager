import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { readStored, writeStored } from '../utils/storage'

const sessionValues = new Map<string, unknown>()

export function usePersistentState<T>(
  key: string,
  fallback: T,
  load: (stored: unknown) => T = (stored) => ({ ...fallback, ...(stored as object) })
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    const raw = readStored(key)
    if (!raw) return fallback
    try {
      return load(JSON.parse(raw))
    } catch {
      return fallback
    }
  })

  useEffect(() => {
    writeStored(key, JSON.stringify(value))
  }, [key, value])

  return [value, setValue]
}

export function useSessionState<T>(key: string, initial: T): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => (sessionValues.has(key) ? (sessionValues.get(key) as T) : initial))

  useEffect(() => {
    sessionValues.set(key, value)
  }, [key, value])

  return [value, setValue]
}

export const PAGE_SIZES = [50, 100, 200]

export function loadPageSize(stored: unknown): number {
  return typeof stored === 'number' && PAGE_SIZES.includes(stored) ? stored : 50
}
