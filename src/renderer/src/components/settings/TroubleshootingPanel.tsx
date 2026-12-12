import Advanced from '../common/Advanced'
import ToggleRow from '../common/ToggleRow'
import { t } from '../../i18n'
import DiagnosticsSettings from './DiagnosticsSettings'
import VideoToolsSettings from './VideoToolsSettings'
import SettingsCard from './SettingsCard'
import WorkshopAcfSettings from './WorkshopAcfSettings'
import type { TroubleshootingSettings } from './useTroubleshootingSettings'

interface Props {
  troubleshooting: TroubleshootingSettings
}

export default function TroubleshootingPanel({ troubleshooting }: Props) {
  const {
    disablePuppetAnimation,
    scriptLimits,
    handleResetEngineSettings,
    handleScriptLimitsToggle,
    handleDisablePuppetAnimationToggle
  } = troubleshooting

  return (
    <div className="settings-sections max-w-lg">
      <SettingsCard title={t('settings.troubleshooting')} hint={t('settings.puppetHint')}>
        <ToggleRow on={disablePuppetAnimation} onToggle={() => void handleDisablePuppetAnimationToggle()} margin="">
          <span className="text-sm text-gray-300">{t('settings.puppet')}</span>
        </ToggleRow>
        <Advanced inUse={scriptLimits}>
          <ToggleRow on={scriptLimits} onToggle={() => void handleScriptLimitsToggle()} margin="">
            <span className="text-sm text-gray-300">{t('settings.scriptLimits')}</span>
          </ToggleRow>
          <p className="text-xs text-gray-600">{t('settings.scriptLimitsHint')}</p>
        </Advanced>
      </SettingsCard>

      <VideoToolsSettings />

      <Advanced>
        <WorkshopAcfSettings />
      </Advanced>

      <DiagnosticsSettings />

      <SettingsCard title={t('settings.resetTitle')} hint={t('settings.resetHint')}>
        <button
          onClick={() => void handleResetEngineSettings()}
          className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300 hover:bg-red-500/20"
        >
          {t('settings.resetButton')}
        </button>
      </SettingsCard>
    </div>
  )
}
