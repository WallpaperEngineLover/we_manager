import { useState } from 'react'
import { t } from '../../i18n'
import type { AppConfigSnapshot as AppConfig } from '@shared/types'
import { useBoolSetting } from '../../hooks/useBoolSetting'
import { useTransientValue } from '../../hooks/useTransientFlag'
import { useSavedText } from './useSavedText'

export function useFpsSettings() {
  const defaultFps = useSavedText(async (text) => {
    const parsed = text.trim() === '' ? null : parseInt(text, 10)
    if (parsed !== null && (isNaN(parsed) || parsed < 1)) return false
    await window.electronAPI.config.setDefaultFps(parsed)
  })
  const recommendedFps = useBoolSetting((value) => window.electronAPI.config.setRecommendedFpsEnabled(value))
  const recommendedWebFps = useBoolSetting((value) => window.electronAPI.config.setRecommendedWebFpsEnabled(value), true)
  const [resetFpsConfirm, setResetFpsConfirm] = useState(false)
  const [resetFpsMsg, flashResetFpsMsg] = useTransientValue<string | null>(null, 3000)

  function applyConfig(cfg: AppConfig) {
    defaultFps.load(cfg.defaultFps != null ? String(cfg.defaultFps) : '')
    recommendedFps.set(cfg.recommendedFpsEnabled)
    recommendedWebFps.set(cfg.recommendedWebFpsEnabled)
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
    recommendedFps,
    recommendedWebFps,
    resetFpsConfirm,
    setResetFpsConfirm,
    resetFpsMsg,
    handleResetFpsOverrides
  }
}

export type FpsSettings = ReturnType<typeof useFpsSettings>
