import { useMemo, useState } from 'react'
import { useStableCallback } from '../../../hooks/useStableCallback'

export function useDraftCommit<T>(saved: T, save: (value: T) => Promise<void>) {
  const [draft, setDraft] = useState<T | null>(null)
  const [committing, setCommitting] = useState(false)

  const commit = useStableCallback(async (value: T) => {
    setCommitting(true)
    try {
      await save(value)
    } finally {
      setDraft(null)
      setCommitting(false)
    }
  })

  const value = draft ?? saved
  return useMemo(() => ({ value, setDraft, committing, commit }), [value, committing, commit])
}

export type DraftEdit<T> = ReturnType<typeof useDraftCommit<T>>
