import { t } from '../../i18n'
import Advanced from '../common/Advanced'
import { useConfig } from '../../hooks/queries'
import DefaultVolumeSetting from './DefaultVolumeSetting'
import DisplaySettings from './DisplaySettings'
import { SavedNumberField } from './SavedFields'
import { SectionTitle, SettingField, textInputClass } from './SettingsCard'
import SplitScreenSettings from './SplitScreenSettings'
import type { DisplaySettingsState } from './useDisplaySettings'

interface Props {
  display: DisplaySettingsState
}

export default function DisplayPanel({ display }: Props) {
  const { screens, screensRefreshing, audioScreen, ambientVolume, audioSensitivity, handleAudioScreenChange, handleRefreshScreens } = display
  const hasSplitScreen = Object.keys(useConfig()?.splitScreens ?? {}).length > 0

  return (
    <div className="settings-sections max-w-lg">
      <DisplaySettings screens={screens} />

      <Advanced inUse={hasSplitScreen}>
        <SplitScreenSettings />
      </Advanced>

      <div>
        <SectionTitle title={t('settings.audio')} hint={t('settings.audioHint')} />
        <div className="mt-3 space-y-4">
          <SettingField label={t('settings.audioScreen')} hint={t('settings.audioScreenHint')}>
            <div className="flex items-center gap-2">
              <select
                value={audioScreen ?? ''}
                onChange={(e) => void handleAudioScreenChange(e.target.value || null)}
                className={`w-56 ${textInputClass}`}
              >
                <option value="">{t('settings.allScreensDefault')}</option>
                {audioScreen && !screens.includes(audioScreen) && <option value={audioScreen}>{audioScreen}</option>}
                {screens.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void handleRefreshScreens()}
                disabled={screensRefreshing}
                className="rounded-lg bg-fg/5 px-3 py-2 text-sm text-gray-300 outline-none hover:bg-fg/10 disabled:opacity-50"
                title={t('settings.redetectHint')}
              >
                {screensRefreshing ? '...' : t('settings.redetect')}
              </button>
            </div>
          </SettingField>
          <DefaultVolumeSetting />
          <SavedNumberField
            field={ambientVolume}
            label={t('settings.ambientVolume')}
            hint={t('settings.ambientVolumeHint')}
            min={0}
            max={128}
            placeholder={t('settings.ambientPlaceholder')}
            width="w-44"
          />
          <SavedNumberField
            field={audioSensitivity}
            label={t('settings.audioSensitivity')}
            hint={t('settings.audioSensitivityHint')}
            min={0}
            max={200}
            unit="%"
            width="w-44"
          />
        </div>
      </div>
    </div>
  )
}
