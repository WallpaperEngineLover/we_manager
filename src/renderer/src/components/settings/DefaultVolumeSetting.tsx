import { useQueryClient } from '@tanstack/react-query'
import { DEFAULT_ENGINE_VOLUME } from '@shared/constants'
import { t } from '../../i18n'
import { useConfig } from '../../hooks/queries'
import RangeInput from '../common/RangeInput'
import { useDraftCommit } from '../common/sidebar/useDraftCommit'

export default function DefaultVolumeSetting() {
  const queryClient = useQueryClient()
  const saved = useConfig()?.defaultWallpaperVolume ?? DEFAULT_ENGINE_VOLUME
  const edit = useDraftCommit(saved, async (volume) => {
    await window.electronAPI.config.setDefaultWallpaperVolume(volume)
    await queryClient.invalidateQueries({ queryKey: ['config'] })
  })

  return (
    <div>
      <label className="block text-xs text-gray-400 mb-1">{t('settings.defaultWallpaperVolume')}</label>
      <p className="text-xs text-gray-600 mb-2">
        {t('settings.defaultWallpaperVolumeHint')}
      </p>
      <div className="flex items-center gap-3">
        <RangeInput
          min={0}
          max={128}
          value={edit.value}
          disabled={edit.committing}
          className="w-56"
          onLive={edit.setDraft}
          onCommit={(v) => { void edit.commit(v) }}
        />
        <span className="w-10 text-sm text-gray-300">{Math.round((edit.value / 128) * 100)}%</span>
      </div>
    </div>
  )
}
