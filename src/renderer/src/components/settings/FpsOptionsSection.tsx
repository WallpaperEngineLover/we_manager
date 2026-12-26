import { RotateCcw, Film, Globe } from 'lucide-react'
import Advanced from '../common/Advanced'
import ToggleRow from '../common/ToggleRow'
import { t } from '../../i18n'
import { SavedNumberField } from './SavedFields'
import SettingsCard, { SettingField } from './SettingsCard'
import type { FpsSettings } from './useFpsSettings'

interface Props {
  fpsSettings: FpsSettings
}

export default function FpsOptionsSection({ fpsSettings }: Props) {
  const { defaultFps, recommendedFps, recommendedWebFps, resetFpsConfirm, setResetFpsConfirm, resetFpsMsg, handleResetFpsOverrides } = fpsSettings

  return (
    <SettingsCard title={t('settings.weOptions')} hint={t('settings.weOptionsHint')}>
      <SavedNumberField
        field={defaultFps}
        label={t('settings.defaultFps')}
        hint={t('settings.defaultFpsHint')}
        min={1}
        max={360}
        placeholder={t('settings.unlimited')}
        width="w-28"
      />
      <div>
        <ToggleRow on={recommendedFps.on} onToggle={() => void recommendedFps.toggle()} margin="mt-1">
          <span className="flex items-center gap-2 text-sm text-gray-300">
            <Film size={16} />
            {t('settings.recommendedVideo')}
          </span>
        </ToggleRow>
        <p className="mt-2 text-xs text-gray-600">
          {t('settings.recommendedVideoHint')}
        </p>
      </div>
      <div>
        <ToggleRow on={recommendedWebFps.on} onToggle={() => void recommendedWebFps.toggle()} margin="mt-1">
          <span className="flex items-center gap-2 text-sm text-gray-300">
            <Globe size={16} />
            {t('settings.recommendedWeb')}
          </span>
        </ToggleRow>
        <p className="mt-2 text-xs text-gray-600">
          {t('settings.recommendedWebHint')}
        </p>
      </div>
      <Advanced>
        <SettingField label={t('settings.resetFps')} hint={t('settings.resetFpsHint')}>
          {resetFpsConfirm ? (
            <div className="flex items-center gap-2">
              <span className="text-xs text-gray-400">{t('settings.areYouSure')}</span>
              <button
                onClick={() => void handleResetFpsOverrides()}
                className="rounded-lg bg-red-600/80 px-3 py-1.5 text-xs text-white hover:bg-red-600"
              >
                {t('settings.resetAllConfirm')}
              </button>
              <button
                onClick={() => { setResetFpsConfirm(false) }}
                className="rounded-lg bg-fg/5 px-3 py-1.5 text-xs text-gray-400 hover:bg-fg/10"
              >
                {t('common.cancel')}
              </button>
            </div>
          ) : (
            <button
              onClick={() => void handleResetFpsOverrides()}
              className="flex items-center gap-2 rounded-lg bg-fg/5 px-4 py-2 text-sm text-gray-300 hover:bg-fg/10"
            >
              <RotateCcw size={14} />
              {t('settings.resetAllFps')}
            </button>
          )}
          {resetFpsMsg && (
            <p className="mt-2 text-xs text-gray-400">{resetFpsMsg}</p>
          )}
        </SettingField>
      </Advanced>
    </SettingsCard>
  )
}
