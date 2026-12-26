import { useEffect, useState } from 'react'
import type { AppConfigSnapshot as AppConfig } from '@shared/types'
import { useBusy } from '../../hooks/useBusy'
import { useSavedText } from './useSavedText'

export function useDisplaySettings() {
  const [screens, setScreens] = useState<string[]>([])
  const [screensRefreshing, runRefresh] = useBusy()
  const [audioScreen, setAudioScreen] = useState<string | null>(null)

  const ambientVolume = useSavedText(async (text) => {
    const parsed = text.trim() === '' ? null : parseInt(text, 10)
    if (parsed !== null && (isNaN(parsed) || parsed < 0 || parsed > 128)) return false
    await window.electronAPI.config.setAmbientVolume(parsed)
    if (parsed !== null) await window.electronAPI.lwe.hotswapSettings({ ambientVolume: parsed })
  })

  const audioSensitivity = useSavedText(async (text) => {
    const percent = parseInt(text, 10)
    if (isNaN(percent) || percent < 0 || percent > 200) return false
    const multiplier = percent / 100
    await window.electronAPI.config.setDefaultAudioSensitivity(multiplier)
    // per-wallpaper overrides win over "*"
    await window.electronAPI.lwe.hotswapSettings({ audioSensitivity: { '*': multiplier } })
  }, '100')

  function applyConfig(cfg: AppConfig) {
    setAudioScreen(cfg.audioScreen)
    ambientVolume.load(cfg.ambientVolume != null ? String(cfg.ambientVolume) : '')
    audioSensitivity.load(String(Math.round(cfg.defaultAudioSensitivity * 100)))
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

  return {
    applyConfig,
    screens,
    screensRefreshing,
    audioScreen,
    ambientVolume,
    audioSensitivity,
    handleAudioScreenChange,
    handleRefreshScreens
  }
}

export type DisplaySettingsState = ReturnType<typeof useDisplaySettings>
