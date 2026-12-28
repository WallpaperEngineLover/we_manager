import { useToast } from '../common/Toast'
import { t } from '../../i18n'
import { useConfigToggle } from '../../hooks/useConfigToggle'

export function useTroubleshootingSettings(onReset: () => void) {
  const { showToast } = useToast()
  const disablePuppetAnimation = useConfigToggle('disablePuppetAnimation', (value) => window.electronAPI.config.setDisablePuppetAnimation(value))
  const scriptLimits = useConfigToggle('scriptLimits', (value) => window.electronAPI.config.setScriptLimits(value))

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
    disablePuppetAnimation,
    scriptLimits,
    handleResetEngineSettings
  }
}

export type TroubleshootingSettings = ReturnType<typeof useTroubleshootingSettings>
