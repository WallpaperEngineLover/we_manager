import { useState } from 'react'
import { useTransientFlag } from '../../hooks/useTransientFlag'

/** A field with a save button, `save` answers false for a text it does not take */
export function useSavedText(save: (text: string) => Promise<unknown>, initial = '') {
  const [text, load] = useState(initial)
  const [saved, flashSaved, setSaved] = useTransientFlag(2000)

  function edit(next: string) {
    load(next)
    setSaved(false)
  }

  async function submit() {
    if ((await save(text)) !== false) flashSaved()
  }

  return { text, saved, load, edit, submit }
}

export function useSavedFolder(save: (path: string) => Promise<unknown>) {
  const field = useSavedText(save)

  async function browse() {
    const picked = await window.electronAPI.config.pickFolder()
    if (picked) field.edit(picked)
  }

  return { ...field, browse }
}

export type SavedText = ReturnType<typeof useSavedText>
export type SavedFolder = ReturnType<typeof useSavedFolder>
