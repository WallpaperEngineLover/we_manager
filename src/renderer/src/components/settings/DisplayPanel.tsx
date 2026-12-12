import { Save } from 'lucide-react'
import { t } from '../../i18n'
import Advanced from '../common/Advanced'
import { useConfig } from '../../hooks/queries'
import DefaultVolumeSetting from './DefaultVolumeSetting'
import DisplaySettings from './DisplaySettings'
import SplitScreenSettings from './SplitScreenSettings'
import type { DisplaySettingsState } from './useDisplaySettings'

interface Props {
  display: DisplaySettingsState
}

export default function DisplayPanel({ display }: Props) {
  const {
    screens,
    screensRefreshing,
    audioScreen,
    ambientVolume,
    setAmbientVolume,
    ambientVolumeSaved,
    setAmbientVolumeSaved,
    defaultAudioSensitivity,
    setDefaultAudioSensitivity,
    defaultAudioSensitivitySaved,
    setDefaultAudioSensitivitySaved,
    handleAudioScreenChange,
    handleRefreshScreens,
    handleSaveAmbientVolume,
    handleSaveDefaultAudioSensitivity
  } = display
  const hasSplitScreen = Object.keys(useConfig()?.splitScreens ?? {}).length > 0

  return (
    <div className="settings-sections max-w-lg">
      <DisplaySettings screens={screens} />

      <Advanced inUse={hasSplitScreen}>
        <SplitScreenSettings />
      </Advanced>

      <div>
        <label className="block text-xs font-medium uppercase tracking-wide text-gray-500">
          {t('settings.audio')}
        </label>
        <p className="mt-1 text-xs text-gray-600">
          {t('settings.audioHint')}
        </p>
        <div className="mt-3 space-y-4">
          <div>
            <label className="block text-xs text-gray-400 mb-1">{t('settings.audioScreen')}</label>
            <p className="text-xs text-gray-600 mb-2">
              {t('settings.audioScreenHint')}
            </p>
            <div className="flex items-center gap-2">
              <select
                value={audioScreen ?? ''}
                onChange={(e) => void handleAudioScreenChange(e.target.value || null)}
                className="w-56 rounded-lg bg-fg/5 px-3 py-2 text-sm text-gray-200 outline-none focus:ring-1 focus:ring-accent-500"
              >
                <option value="">{t('settings.allScreensDefault')}</option>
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
          </div>
          <DefaultVolumeSetting />
          <div>
            <label className="block text-xs text-gray-400 mb-1">{t('settings.ambientVolume')}</label>
            <p className="text-xs text-gray-600 mb-2">
              {t('settings.ambientVolumeHint')}
            </p>
            <div className="flex gap-2 items-center">
              <input
                type="number"
                min={0}
                max={128}
                placeholder={t('settings.ambientPlaceholder')}
                value={ambientVolume}
                onChange={(e) => { setAmbientVolume(e.target.value); setAmbientVolumeSaved(false) }}
                onKeyDown={(e) => void (e.key === 'Enter' && handleSaveAmbientVolume())}
                className="w-44 rounded-lg bg-fg/5 px-3 py-2 text-sm text-gray-200 outline-none focus:ring-1 focus:ring-accent-500"
              />
              <button
                onClick={() => void handleSaveAmbientVolume()}
                className="flex items-center gap-2 rounded-lg bg-accent-600 px-4 py-2 text-sm font-medium text-white hover:bg-accent-500"
              >
                <Save size={14} />
                {ambientVolumeSaved ? t('common.saved') : t('common.save')}
              </button>
            </div>
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">{t('settings.audioSensitivity')}</label>
            <p className="text-xs text-gray-600 mb-2">
              {t('settings.audioSensitivityHint')}
            </p>
            <div className="flex gap-2 items-center">
              <input
                type="number"
                min={0}
                max={200}
                value={defaultAudioSensitivity}
                onChange={(e) => { setDefaultAudioSensitivity(e.target.value); setDefaultAudioSensitivitySaved(false) }}
                onKeyDown={(e) => void (e.key === 'Enter' && handleSaveDefaultAudioSensitivity())}
                className="w-44 rounded-lg bg-fg/5 px-3 py-2 text-sm text-gray-200 outline-none focus:ring-1 focus:ring-accent-500"
              />
              <span className="text-sm text-gray-500">%</span>
              <button
                onClick={() => void handleSaveDefaultAudioSensitivity()}
                className="flex items-center gap-2 rounded-lg bg-accent-600 px-4 py-2 text-sm font-medium text-white hover:bg-accent-500"
              >
                <Save size={14} />
                {defaultAudioSensitivitySaved ? t('common.saved') : t('common.save')}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
