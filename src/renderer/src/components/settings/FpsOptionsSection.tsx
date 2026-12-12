import { Save, RotateCcw, Film, Globe } from 'lucide-react'
import Advanced from '../common/Advanced'
import ToggleRow from '../common/ToggleRow'
import { t } from '../../i18n'
import type { FpsSettings } from './useFpsSettings'

interface Props {
  fpsSettings: FpsSettings
}

export default function FpsOptionsSection({ fpsSettings }: Props) {
  const {
    defaultFps,
    setDefaultFps,
    fpsSaved,
    setFpsSaved,
    recommendedFpsEnabled,
    recommendedWebFpsEnabled,
    resetFpsConfirm,
    setResetFpsConfirm,
    resetFpsMsg,
    handleSaveDefaultFps,
    handleRecommendedFpsToggle,
    handleRecommendedWebFpsToggle,
    handleResetFpsOverrides
  } = fpsSettings

  return (
    <div>
      <label className="block text-xs font-medium uppercase tracking-wide text-gray-500">
        {t('settings.weOptions')}
      </label>
      <p className="mt-1 text-xs text-gray-600">
        {t('settings.weOptionsHint')}
      </p>
      <div className="mt-3 space-y-3">
        <div>
          <label className="block text-xs text-gray-400 mb-1">{t('settings.defaultFps')}</label>
          <p className="text-xs text-gray-600 mb-2">
            {t('settings.defaultFpsHint')}
          </p>
          <div className="flex gap-2 items-center">
            <input
              type="number"
              min={1}
              max={360}
              placeholder={t('settings.unlimited')}
              value={defaultFps}
              onChange={(e) => { setDefaultFps(e.target.value); setFpsSaved(false) }}
              onKeyDown={(e) => void (e.key === 'Enter' && handleSaveDefaultFps())}
              className="w-28 rounded-lg bg-fg/5 px-3 py-2 text-sm text-gray-200 outline-none focus:ring-1 focus:ring-accent-500"
            />
            <button
              onClick={() => void handleSaveDefaultFps()}
              className="flex items-center gap-2 rounded-lg bg-accent-600 px-4 py-2 text-sm font-medium text-white hover:bg-accent-500"
            >
              <Save size={14} />
              {fpsSaved ? t('common.saved') : t('common.save')}
            </button>
          </div>
        </div>
        <div>
          <ToggleRow on={recommendedFpsEnabled} onToggle={() => void handleRecommendedFpsToggle()} margin="mt-1">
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
          <ToggleRow on={recommendedWebFpsEnabled} onToggle={() => void handleRecommendedWebFpsToggle()} margin="mt-1">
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
          <div>
            <label className="block text-xs text-gray-400 mb-1">{t('settings.resetFps')}</label>
            <p className="text-xs text-gray-600 mb-2">
              {t('settings.resetFpsHint')}
            </p>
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
          </div>
        </Advanced>
      </div>
    </div>
  )
}
