import { PLAYBACK_HOTKEYS, type PlaybackHotkey } from '@shared/hotkeys'
import { useHotkeys } from '../../hooks/useHotkeys'

const run = (action: PlaybackHotkey) => () => { void window.electronAPI.hotkeys.run(action) }

export default function PlaybackHotkeys() {
  useHotkeys(Object.fromEntries(PLAYBACK_HOTKEYS.map((action) => [action, run(action)])))
  return null
}
