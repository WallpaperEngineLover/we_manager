import { useEffect, useState } from 'react'
import type { AppConfigSnapshot as AppConfig } from '@shared/types'
import { useBusy } from '../../hooks/useBusy'
import { useTransientFlag } from '../../hooks/useTransientFlag'

export function useDisplaySettings() {
  const [screens, setScreens] = useState<string[]>([])
  const [screensRefreshing, runRefresh] = useBusy()
  const [audioScreen, setAudioScreen] = useState<string | null>(null)
  const [ambientVolume, setAmbientVolume] = useState<string>('')
  const [ambientVolumeSaved, flashAmbientVolumeSaved, setAmbientVolumeSaved] = useTransientFlag(2000)
  const [defaultAudioSensitivity, setDefaultAudioSensitivity] = useState<string>('100')
  const [defaultAudioSensitivitySaved, flashDefaultAudioSensitivitySaved, setDefaultAudioSensitivitySaved] = useTransientFlag(2000)

  function applyConfig(cfg: AppConfig) {
    setAudioScreen(cfg.audioScreen)
    setAmbientVolume(cfg.ambientVolume != null ? String(cfg.ambientVolume) : '')
    setDefaultAudioSensitivity(String(Math.round(cfg.defaultAudioSensitivity * 100)))
  }

  useEffect(() => {
    window.electronAPI.lwe.listScreens().then(setScreens).catch(console.error)
  }, [])

  async function handleAudioScreenChange(screen: string | null) {
    setAudioScreen(screen)
    await window.electronAPI.config.setAudioScreen(screen)
    await window.electronAPI.lwe.hotswapSettings({ audioScreen: screen ?? '' })
  }

  function handleRefreshScreens() {
    return runRefresh(async () => {
      setScreens(await window.electronAPI.lwe.listScreens())
    })
  }

  async function handleSaveAmbientVolume() {
    const parsed = ambientVolume.trim() === '' ? null : parseInt(ambientVolume, 10)
    if (parsed !== null && (isNaN(parsed) || parsed < 0 || parsed > 128)) return
    await window.electronAPI.config.setAmbientVolume(parsed)
    if (parsed !== null) {
      await window.electronAPI.lwe.hotswapSettings({ ambientVolume: parsed })
    }
    flashAmbientVolumeSaved()
  }

  async function handleSaveDefaultAudioSensitivity() {
    const percent = parseInt(defaultAudioSensitivity, 10)
    if (isNaN(percent) || percent < 0 || percent > 200) return
    const multiplier = percent / 100
    await window.electronAPI.config.setDefaultAudioSensitivity(multiplier)
    // per-wallpaper overrides win over "*"

    await window.electronAPI.lwe.hotswapSettings({ audioSensitivity: { '*': multiplier } })
    flashDefaultAudioSensitivitySaved()
  }

  return {
    applyConfig,
    screens,
    screensRefreshing,
    audioScreen,
    ambientVolume,
    setAmbientVolume,
    ambientVolumeSaved,
    setAmbientVolumeSaved,
    defaultAudioSensitivity,
    setDefaultAudioSensitivity,
    defaultAudioSensitivitySaved,
    setDefaultAudioSensitivitySaved,
    handleAudioScreenChange,
    handleRefreshScreens,
    handleSaveAmbientVolume,
    handleSaveDefaultAudioSensitivity
  }
}

export type DisplaySettingsState = ReturnType<typeof useDisplaySettings>
