import { useQueryClient } from '@tanstack/react-query'
import type { AppConfigSnapshot } from '@shared/types'
import { ipcMessage } from '@shared/ipcError'
import { WARNING, useToast } from '../common/Toast'
import { saveConfig, useConfig } from '../../hooks/queries'
import { useConfigToggle } from '../../hooks/useConfigToggle'

type Autostart = Pick<AppConfigSnapshot, 'autostartEnabled' | 'autostartMinimized' | 'autostartPlaylistId'>

const NO_AUTOSTART: Autostart = { autostartEnabled: false, autostartMinimized: false, autostartPlaylistId: null }

export function useSystemSettings() {
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const config = useConfig()
  const tray = useConfigToggle('trayEnabled', (value) => window.electronAPI.config.setTrayEnabled(value))
  const { autostartEnabled, autostartMinimized, autostartPlaylistId } = config ?? NO_AUTOSTART

  async function saveAutostart(patch: Partial<Autostart>) {
    const { autostartEnabled: enabled, autostartMinimized: minimized, autostartPlaylistId: playlistId } = {
      ...(queryClient.getQueryData<AppConfigSnapshot>(['config']) ?? NO_AUTOSTART),
      ...patch
    }
    try {
      await saveConfig(queryClient, patch, () => window.electronAPI.config.setAutostart(enabled, minimized, playlistId))
    } catch (err) {
      showToast(ipcMessage(err), WARNING)
    }
  }

  return {
    tray,
    autostartSupported: config?.autostartSupported ?? false,
    autostartCompositorLine: config?.autostartCompositorLine ?? null,
    autostartEnabled,
    autostartMinimized,
    autostartPlaylistId,
    saveAutostart
  }
}

export type SystemSettings = ReturnType<typeof useSystemSettings>
