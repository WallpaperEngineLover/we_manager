import { useEffect, useEffectEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { actionFor, comboFromKey, type HotkeyAction } from '@shared/hotkeys'
import { isDialogOpen, isEditingText } from '../utils/dom'

export const HOTKEYS_KEY = ['hotkeys']

export function useHotkeyState() {
  return useQuery({ queryKey: HOTKEYS_KEY, queryFn: () => window.electronAPI.hotkeys.get() }).data
}

export function useHotkeys(handlers: Partial<Record<HotkeyAction, () => void>>): void {
  const bindings = useHotkeyState()?.bindings

  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (!bindings || e.defaultPrevented || e.repeat || isEditingText()) return
    const combo = comboFromKey(e)
    const action = combo ? actionFor(bindings, combo, Object.keys(handlers) as HotkeyAction[]) : null
    if (!action || isDialogOpen()) return
    e.preventDefault()
    handlers[action]?.()
  })

  useEffect(() => {
    const listener = (e: KeyboardEvent): void => { onKeyDown(e) }
    window.addEventListener('keydown', listener)
    return () => { window.removeEventListener('keydown', listener) }
  }, [])
}
