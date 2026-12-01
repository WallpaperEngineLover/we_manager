import { useToast } from '../common/Toast'
import { t } from '../../i18n'
import type { AppConfigSnapshot as AppConfig } from '@shared/types'
import { useBoolSetting } from '../../hooks/useBoolSetting'

export function useTroubleshootingSettings(onReset: () => void) {
  const { showToast } = useToast()
  const disablePuppetAnimation = useBoolSetting((value) => window.electronAPI.config.setDisablePuppetAnimation(value))
  const scriptLimits = useBoolSetting((value) => window.electronAPI.config.setScriptLimits(value))

  function applyConfig(cfg: AppConfig) {
    disablePuppetAnimation.set(cfg.disablePuppetAnimation)
    scriptLimits.set(cfg.scriptLimits)
  }

  async function handleResetEngineSettings() {
    if (!confirm(t('settings.resetConfirm'))) return
    try {
      await window.electronAPI.config.resetEngineSettings()
    } catch {
      showToast(t('settings.resetFailed'), { warning: true })
      return
    }
    onReset()
    showToast(t('settings.resetDone'))
  }

  return {
    applyConfig,
    disablePuppetAnimation: disablePuppetAnimation.on,
    scriptLimits: scriptLimits.on,
    handleResetEngineSettings,
    handleScriptLimitsToggle: scriptLimits.toggle,
    handleDisablePuppetAnimationToggle: disablePuppetAnimation.toggle
  }
}

export type TroubleshootingSettings = ReturnType<typeof useTroubleshootingSettings>
