import { useState } from 'react'
import { useKeyedCommits } from '../../../hooks/useKeyedCommits'

/** One value that is edited and saved: edits made during a save go out after it, `scope` is the wallpaper they belong to */
export function useDraftCommit<T>(scope: string, saved: T, save: (value: T) => Promise<void>) {
  const [draft, setScoped] = useState<{ scope: string; value: T } | null>(null)
  const { values, saving, commit: send } = useKeyedCommits<T>(scope, { value: saved }, (next) => save(next.value))
  const committed = values.value

  function commit(value: T) {
    setScoped(null)
    send('value', value)
  }

  return {
    value: draft?.scope === scope ? draft.value : committed,
    committed,
    setDraft: (value: T | null) => { setScoped(value === null ? null : { scope, value }) },
    committing: saving,
    commit
  }
}

export type DraftEdit<T> = ReturnType<typeof useDraftCommit<T>>
