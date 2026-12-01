import { useEffect, useState } from 'react'
import type { AppConfigSnapshot as AppConfig } from '@shared/types'
import { useBoolSetting } from '../../hooks/useBoolSetting'

export function useSystemSettings() {
  const tray = useBoolSetting((value) => window.electronAPI.config.setTrayEnabled(value))
  const [autostartSupported, setAutostartSupported] = useState(false)
  const [autostartCompositorLine, setAutostartCompositorLine] = useState<string | null>(null)
  const [autostartEnabled, setAutostartEnabledState] = useState(false)
  const [autostartMinimized, setAutostartMinimized] = useState(false)
  const [autostartPlaylistId, setAutostartPlaylistId] = useState<string | null>(null)
  const [playlists, setPlaylists] = useState<{ id: string; title: string }[]>([])

  function applyConfig(cfg: AppConfig) {
    tray.set(cfg.trayEnabled)
    setAutostartSupported(cfg.autostartSupported)
    setAutostartCompositorLine(cfg.autostartCompositorLine)
    setAutostartEnabledState(cfg.autostartEnabled)
    setAutostartMinimized(cfg.autostartMinimized)
    setAutostartPlaylistId(cfg.autostartPlaylistId)
  }

  useEffect(() => {
    window.electronAPI.playlist.getAll().then((all) => { setPlaylists(all.map((p) => ({ id: p.id, title: p.title }))); }).catch(console.error)
  }, [])

  async function saveAutostart(patch: {
    enabled?: boolean
    minimized?: boolean
    playlistId?: string | null
  }) {
    const enabled = patch.enabled ?? autostartEnabled
    const minimized = patch.minimized ?? autostartMinimized
    const playlistId = 'playlistId' in patch ? patch.playlistId! : autostartPlaylistId
    setAutostartEnabledState(enabled)
    setAutostartMinimized(minimized)
    setAutostartPlaylistId(playlistId)
    await window.electronAPI.config.setAutostart(enabled, minimized, playlistId)
  }

  return {
    applyConfig,
    trayEnabled: tray.on,
    autostartSupported,
    autostartCompositorLine,
    autostartEnabled,
    autostartMinimized,
    autostartPlaylistId,
    playlists,
    handleTrayToggle: tray.toggle,
    saveAutostart
  }
}

export type SystemSettings = ReturnType<typeof useSystemSettings>
