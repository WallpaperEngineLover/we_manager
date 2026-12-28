import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { saveConfig, useConfig } from '../../hooks/queries'
import { useBusy } from '../../hooks/useBusy'
import { useSavedText } from './useSavedText'

export function useDisplaySettings() {
  const queryClient = useQueryClient()
  const config = useConfig()
  const [screens, setScreens] = useState<string[]>([])
  const [screensRefreshing, runRefresh] = useBusy()

  const ambientVolume = useSavedText(String(config?.ambientVolume ?? ''), async (text) => {
    const parsed = text.trim() === '' ? null : parseInt(text, 10)
    if (parsed !== null && (isNaN(parsed) || parsed < 0 || parsed > 128)) return false
    await window.electronAPI.config.setAmbientVolume(parsed)
    if (parsed !== null) await window.electronAPI.lwe.hotswapSettings({ ambientVolume: parsed })
  })

  const audioSensitivity = useSavedText(String(Math.round((config?.defaultAudioSensitivity ?? 1) * 100)), async (text) => {
    const percent = parseInt(text, 10)
    if (isNaN(percent) || percent < 0 || percent > 200) return false
    const multiplier = percent / 100
    await window.electronAPI.config.setDefaultAudioSensitivity(multiplier)
    // per-wallpaper overrides win over "*"
    await window.electronAPI.lwe.hotswapSettings({ audioSensitivity: { '*': multiplier } })
  })

  useEffect(() => {
    window.electronAPI.lwe.listScreens().then(setScreens).catch(console.error)
  }, [])

  async function handleAudioScreenChange(screen: string | null) {
    await saveConfig(queryClient, { audioScreen: screen }, () => window.electronAPI.config.setAudioScreen(screen))
    await window.electronAPI.lwe.hotswapSettings({ audioScreen: screen ?? '' })
  }

  function handleRefreshScreens() {
    return runRefresh(async () => {
      setScreens(await window.electronAPI.lwe.listScreens())
      for (const key of ['mirrored-screens', 'display-targets']) void queryClient.invalidateQueries({ queryKey: [key] })
    })
  }

  return {
    screens,
    screensRefreshing,
    audioScreen: config?.audioScreen ?? null,
    ambientVolume,
    audioSensitivity,
    handleAudioScreenChange,
    handleRefreshScreens
  }
}

export type DisplaySettingsState = ReturnType<typeof useDisplaySettings>
