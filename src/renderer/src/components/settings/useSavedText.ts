import { useState } from 'react'
import { ipcMessage } from '@shared/ipcError'
import { useQueryClient } from '@tanstack/react-query'
import { useBusy } from '../../hooks/useBusy'
import { useTransientFlag } from '../../hooks/useTransientFlag'

/** What was typed but not saved yet. It goes when the saved text changes, by this field or from elsewhere, but text
 *  typed while the field is `saving` is newer than what that save brings, and stays */
export function useDraft(saved: string, saving: boolean) {
  const [draft, setDraft] = useState<{ text: string; over: string | null } | null>(null)
  const outdated = draft !== null && draft.over !== null && draft.over !== saved
  // left in place it would come back once the saved text is the old one again
  if (outdated) setDraft(null)
  const text = draft && !outdated ? draft.text : saved

  return {
    text,
    edit: (next: string) => { setDraft({ text: next, over: saving ? null : saved }) },
    drop: () => { setDraft((current) => (current?.text === text ? null : current)) }
  }
}

/** A field with a save button, `save` answers false for a text it does not take */
export function useSavedText(savedText: string, save: (text: string) => Promise<unknown>) {
  const queryClient = useQueryClient()
  const [saving, run] = useBusy()
  const { text, edit: editDraft, drop } = useDraft(savedText, saving)
  const [saved, flashSaved, setSaved] = useTransientFlag(2000)
  const [refused, setRefused] = useState(false)

  function edit(next: string) {
    editDraft(next)
    setSaved(false)
    setRefused(false)
  }

  const submit = () => run(async () => {
    const taken = (await save(text)) !== false
    setRefused(!taken)
    if (!taken) return
    flashSaved()
    await queryClient.invalidateQueries({ queryKey: ['config'] })
    drop()
  })

  return { text, saved, refused, edit, submit }
}

export function useSavedFolder(savedPath: string, save: (path: string) => Promise<unknown>) {
  const [error, setError] = useState<string | null>(null)
  const field = useSavedText(savedPath, async (path) => {
    try {
      await save(path)
      return true
    } catch (err) {
      setError(ipcMessage(err))
      return false
    }
  })

  function edit(next: string) {
    setError(null)
    field.edit(next)
  }

  async function browse() {
    const picked = await window.electronAPI.config.pickFolder()
    if (picked) edit(picked)
  }

  return { ...field, edit, error, browse }
}

export type SavedText = ReturnType<typeof useSavedText>
export type SavedFolder = ReturnType<typeof useSavedFolder>
