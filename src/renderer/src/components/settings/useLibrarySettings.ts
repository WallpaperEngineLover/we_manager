import { useState } from 'react'
import type { AppConfigSnapshot as AppConfig, SteamIdentity } from '@shared/types'
import { useBoolSetting } from '../../hooks/useBoolSetting'
import { useTransientFlag } from '../../hooks/useTransientFlag'

export function useLibrarySettings() {
  const [workshopPath, setWorkshopPath] = useState('')
  const [saved, flashSaved, setSaved] = useTransientFlag(2000)
  const [backupPath, setBackupPath] = useState('')
  const [backupSaved, flashBackupSaved, setBackupSaved] = useTransientFlag(2000)
  const autoUnsubscribe = useBoolSetting((value) => window.electronAPI.config.setAutoUnsubscribeAfterBackup(value))
  const [steamIdentity, setSteamIdentityState] = useState<SteamIdentity>('wallpaper-engine')
  const [steamIdentitySaved, flashSteamIdentitySaved] = useTransientFlag(3000)

  function applyConfig(cfg: AppConfig) {
    setWorkshopPath(cfg.workshopPath ?? cfg.defaultWorkshopPath)
    setBackupPath(cfg.backupPath ?? '')
    autoUnsubscribe.set(cfg.autoUnsubscribeAfterBackup)
    setSteamIdentityState(cfg.steamIdentity)
  }

  async function handleBrowse() {
    const picked = await window.electronAPI.config.pickFolder()
    if (picked) {
      setWorkshopPath(picked)
      setSaved(false)
    }
  }

  async function handleSave() {
    await window.electronAPI.config.setWorkshopPath(workshopPath)
    flashSaved()
  }

  async function handleBrowseBackup() {
    const picked = await window.electronAPI.config.pickFolder()
    if (picked) {
      setBackupPath(picked)
      setBackupSaved(false)
    }
  }

  async function handleSaveBackup() {
    await window.electronAPI.config.setBackupPath(backupPath)
    flashBackupSaved()
  }

  async function handleSteamIdentityChange(identity: SteamIdentity) {
    setSteamIdentityState(identity)
    await window.electronAPI.config.setSteamIdentity(identity)
    flashSteamIdentitySaved()
  }

  return {
    applyConfig,
    workshopPath,
    setWorkshopPath,
    saved,
    setSaved,
    backupPath,
    setBackupPath,
    backupSaved,
    setBackupSaved,
    autoUnsubscribeAfterBackup: autoUnsubscribe.on,
    steamIdentity,
    steamIdentitySaved,
    handleBrowse,
    handleSave,
    handleBrowseBackup,
    handleSaveBackup,
    handleAutoUnsubscribeToggle: autoUnsubscribe.toggle,
    handleSteamIdentityChange
  }
}

export type LibrarySettings = ReturnType<typeof useLibrarySettings>
