import { PLAYBACK_HOTKEYS, playlistHotkeysOf, type PlaybackHotkey } from '@shared/hotkeys'
import { useHotkeyState, useHotkeys } from '../../hooks/useHotkeys'

const run = (action: PlaybackHotkey) => () => { void window.electronAPI.hotkeys.run(action) }

export default function PlaybackHotkeys() {
  const bindings = useHotkeyState()?.bindings
  const actions = [...PLAYBACK_HOTKEYS, ...(bindings ? playlistHotkeysOf(bindings) : [])]
  useHotkeys(Object.fromEntries(actions.map((action) => [action, run(action)])))
  return null
}
