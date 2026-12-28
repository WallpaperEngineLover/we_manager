import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { t } from '../../i18n'
import { useConfig } from '../../hooks/queries'
import { useConfigToggle } from '../../hooks/useConfigToggle'
import { useTransientValue } from '../../hooks/useTransientFlag'
import { useSavedText } from './useSavedText'

export function useFpsSettings() {
  const queryClient = useQueryClient()
  const defaultFps = useSavedText(String(useConfig()?.defaultFps ?? ''), async (text) => {
    const parsed = text.trim() === '' ? null : parseInt(text, 10)
    if (parsed !== null && (isNaN(parsed) || parsed < 1)) return false
    await window.electronAPI.config.setDefaultFps(parsed)
  })
  const recommendedFps = useConfigToggle('recommendedFpsEnabled', (value) => window.electronAPI.config.setRecommendedFpsEnabled(value))
  const recommendedWebFps = useConfigToggle('recommendedWebFpsEnabled', (value) => window.electronAPI.config.setRecommendedWebFpsEnabled(value))
  const [resetFpsConfirm, setResetFpsConfirm] = useState(false)
  const [resetFpsMsg, flashResetFpsMsg] = useTransientValue<string | null>(null, 3000)

  async function handleResetFpsOverrides() {
    if (!resetFpsConfirm) { setResetFpsConfirm(true); return }
    setResetFpsConfirm(false)
    const result = await window.electronAPI.library.resetFpsOverrides()
    void queryClient.invalidateQueries({ queryKey: ['library'] })
    flashResetFpsMsg(t('settings.resetFpsDone', { count: result.count }))
  }

  return {
    defaultFps,
    recommendedFps,
    recommendedWebFps,
    resetFpsConfirm,
    setResetFpsConfirm,
    resetFpsMsg,
    handleResetFpsOverrides
  }
}

export type FpsSettings = ReturnType<typeof useFpsSettings>
