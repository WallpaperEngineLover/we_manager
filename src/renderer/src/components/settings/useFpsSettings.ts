import { useState } from 'react'
import { t } from '../../i18n'
import type { AppConfigSnapshot as AppConfig } from '@shared/types'
import { useBoolSetting } from '../../hooks/useBoolSetting'
import { useTransientFlag, useTransientValue } from '../../hooks/useTransientFlag'

export function useFpsSettings() {
  const [defaultFps, setDefaultFps] = useState<string>('')
  const [fpsSaved, flashFpsSaved, setFpsSaved] = useTransientFlag(2000)
  const recommendedFps = useBoolSetting((value) => window.electronAPI.config.setRecommendedFpsEnabled(value))
  const recommendedWebFps = useBoolSetting((value) => window.electronAPI.config.setRecommendedWebFpsEnabled(value), true)
  const [resetFpsConfirm, setResetFpsConfirm] = useState(false)
  const [resetFpsMsg, flashResetFpsMsg] = useTransientValue<string | null>(null, 3000)

  function applyConfig(cfg: AppConfig) {
    setDefaultFps(cfg.defaultFps != null ? String(cfg.defaultFps) : '')
    recommendedFps.set(cfg.recommendedFpsEnabled)
    recommendedWebFps.set(cfg.recommendedWebFpsEnabled)
  }

  async function handleSaveDefaultFps() {
    const parsed = defaultFps.trim() === '' ? null : parseInt(defaultFps, 10)
    if (parsed !== null && (isNaN(parsed) || parsed < 1)) return
    await window.electronAPI.config.setDefaultFps(parsed)
    flashFpsSaved()
  }

  async function handleResetFpsOverrides() {
    if (!resetFpsConfirm) { setResetFpsConfirm(true); return }
    setResetFpsConfirm(false)
    const result = await window.electronAPI.library.resetFpsOverrides()
    flashResetFpsMsg(t('settings.resetFpsDone', { count: result.count }))
  }

  return {
    applyConfig,
    defaultFps,
    setDefaultFps,
    fpsSaved,
    setFpsSaved,
    recommendedFpsEnabled: recommendedFps.on,
    recommendedWebFpsEnabled: recommendedWebFps.on,
    resetFpsConfirm,
    setResetFpsConfirm,
    resetFpsMsg,
    handleSaveDefaultFps,
    handleRecommendedFpsToggle: recommendedFps.toggle,
    handleRecommendedWebFpsToggle: recommendedWebFps.toggle,
    handleResetFpsOverrides
  }
}

export type FpsSettings = ReturnType<typeof useFpsSettings>
