import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { SteamIdentity } from '@shared/types'
import { saveConfig, useConfig } from '../../hooks/queries'
import { useBackupScan } from '../../hooks/useBackupScan'
import { useConfigToggle } from '../../hooks/useConfigToggle'
import { useTransientFlag } from '../../hooks/useTransientFlag'
import { useSavedFolder } from './useSavedText'

export function useLibrarySettings() {
  const queryClient = useQueryClient()
  const config = useConfig()
  const workshopFolder = useSavedFolder(config?.workshopPath ?? config?.defaultWorkshopPath ?? '', (path) => window.electronAPI.config.setWorkshopPath(path))
  const { scanning: backupScanning, scan: scanBackups } = useBackupScan()
  const [backupScanned, setBackupScanned] = useState<string | null>(null)
  const backupFolder = useSavedFolder(config?.backupPath ?? '', async (path) => {
    await window.electronAPI.config.setBackupPath(path)
    // it can take minutes, the folder is saved already
    void scanBackups().then(setBackupScanned)
  })
  const autoUnsubscribe = useConfigToggle('autoUnsubscribeAfterBackup', (value) => window.electronAPI.config.setAutoUnsubscribeAfterBackup(value))
  const steamBlocked = useConfigToggle('steamBlocked', (value) => window.electronAPI.config.setSteamBlocked(value))
  const keepVotes = useConfigToggle('keepVotes', (value) => window.electronAPI.config.setKeepVotes(value))
  const [steamIdentitySaved, flashSteamIdentitySaved] = useTransientFlag(3000)

  async function handleSteamIdentityChange(steamIdentity: SteamIdentity) {
    await saveConfig(queryClient, { steamIdentity }, () => window.electronAPI.config.setSteamIdentity(steamIdentity))
    flashSteamIdentitySaved()
  }

  return {
    workshopFolder,
    backupFolder,
    backupScanning,
    backupScanned,
    autoUnsubscribe,
    steamBlocked,
    keepVotes,
    steamIdentity: config?.steamIdentity ?? 'wallpaper-engine',
    steamIdentitySaved,
    handleSteamIdentityChange
  }
}

export type LibrarySettings = ReturnType<typeof useLibrarySettings>
