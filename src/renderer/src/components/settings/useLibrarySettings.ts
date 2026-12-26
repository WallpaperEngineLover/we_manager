import { useState } from 'react'
import type { AppConfigSnapshot as AppConfig, SteamIdentity } from '@shared/types'
import { useBoolSetting } from '../../hooks/useBoolSetting'
import { useTransientFlag } from '../../hooks/useTransientFlag'
import { useSavedFolder } from './useSavedText'

export function useLibrarySettings() {
  const workshopFolder = useSavedFolder((path) => window.electronAPI.config.setWorkshopPath(path))
  const backupFolder = useSavedFolder((path) => window.electronAPI.config.setBackupPath(path))
  const autoUnsubscribe = useBoolSetting((value) => window.electronAPI.config.setAutoUnsubscribeAfterBackup(value))
  const steamBlocked = useBoolSetting((value) => window.electronAPI.config.setSteamBlocked(value))
  const [steamIdentity, setSteamIdentityState] = useState<SteamIdentity>('wallpaper-engine')
  const [steamIdentitySaved, flashSteamIdentitySaved] = useTransientFlag(3000)

  function applyConfig(cfg: AppConfig) {
    workshopFolder.load(cfg.workshopPath ?? cfg.defaultWorkshopPath)
    backupFolder.load(cfg.backupPath ?? '')
    autoUnsubscribe.set(cfg.autoUnsubscribeAfterBackup)
    steamBlocked.set(cfg.steamBlocked)
    setSteamIdentityState(cfg.steamIdentity)
  }

  async function handleSteamIdentityChange(identity: SteamIdentity) {
    setSteamIdentityState(identity)
    await window.electronAPI.config.setSteamIdentity(identity)
    flashSteamIdentitySaved()
  }

  return {
    applyConfig,
    workshopFolder,
    backupFolder,
    autoUnsubscribe,
    steamBlocked,
    steamIdentity,
    steamIdentitySaved,
    handleSteamIdentityChange
  }
}

export type LibrarySettings = ReturnType<typeof useLibrarySettings>
