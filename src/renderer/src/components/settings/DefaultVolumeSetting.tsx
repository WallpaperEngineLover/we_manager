import { useQueryClient } from '@tanstack/react-query'
import { DEFAULT_ENGINE_VOLUME } from '@shared/constants'
import { ipcMessage } from '@shared/ipcError'
import { t } from '../../i18n'
import { useConfig } from '../../hooks/queries'
import RangeInput from '../common/RangeInput'
import { WARNING, useToast } from '../common/Toast'
import { SettingField } from './SettingsCard'
import { useDraftCommit } from '../common/sidebar/useDraftCommit'

export default function DefaultVolumeSetting() {
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const saved = useConfig()?.defaultWallpaperVolume ?? DEFAULT_ENGINE_VOLUME
  const edit = useDraftCommit('default-volume', saved, async (volume) => {
    try {
      await window.electronAPI.config.setDefaultWallpaperVolume(volume)
    } catch (err) {
      showToast(ipcMessage(err), WARNING)
    }
    await queryClient.invalidateQueries({ queryKey: ['config'] })
  })

  return (
    <SettingField label={t('settings.defaultWallpaperVolume')} hint={t('settings.defaultWallpaperVolumeHint')}>
      <div className="flex items-center gap-3">
        <RangeInput
          min={0}
          max={128}
          value={edit.value}
          className="w-56"
          onLive={edit.setDraft}
          onCommit={edit.commit}
        />
        <span className="w-10 text-sm text-gray-300">{Math.round((edit.value / 128) * 100)}%</span>
      </div>
    </SettingField>
  )
}
