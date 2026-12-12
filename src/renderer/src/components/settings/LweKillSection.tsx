import { Loader2, Skull } from 'lucide-react'
import Advanced from '../common/Advanced'
import ToggleRow from '../common/ToggleRow'
import { t } from '../../i18n'
import type { LweSettings } from './useLweSettings'

export default function LweKillSection({ lwe }: { lwe: LweSettings }) {
  const {
    killingLwe,
    killMsg,
    killLweOnQuit,
    skipPlaylistResume,
    pauseWallpaperWithPlaylist,
    freshProcessOnPathChange,
    stopPlaylistsOnKillAll,
    forgetOnKillAll,
    handleKillAllLwe
  } = lwe

  return (
    <div className="mt-4">
      <button
        onClick={() => void handleKillAllLwe()}
        disabled={killingLwe}
        className="flex items-center gap-2 rounded-lg bg-red-600/20 px-4 py-2 text-sm text-red-400 hover:bg-red-600/30 disabled:opacity-50"
      >
        {killingLwe ? <Loader2 size={14} className="animate-spin" /> : <Skull size={14} />}
        {killingLwe ? t('lwe.killing') : t('lwe.killAll')}
      </button>
      <p className="mt-1 text-xs text-gray-600">{t('settings.killAllHint')}</p>
      {killMsg && <p className="mt-2 text-xs text-gray-400">{killMsg}</p>}

      <ToggleRow on={killLweOnQuit.on} onToggle={() => void killLweOnQuit.toggle()}>
        <span className="flex items-center gap-2 text-sm text-gray-300">
          <Skull size={16} />
          {t('settings.killOnQuit')}
        </span>
      </ToggleRow>
      <Advanced inUse={stopPlaylistsOnKillAll.on}>
        <ToggleRow on={stopPlaylistsOnKillAll.on} onToggle={() => void stopPlaylistsOnKillAll.toggle()}>
          <span className="text-sm text-gray-300">{t('settings.stopPlaylistsOnKillAll')}</span>
        </ToggleRow>
      </Advanced>
      <Advanced inUse={forgetOnKillAll.on}>
        <ToggleRow on={forgetOnKillAll.on} onToggle={() => void forgetOnKillAll.toggle()}>
          <span className="text-sm text-gray-300">{t('settings.forgetOnKillAll')}</span>
        </ToggleRow>
      </Advanced>
      <ToggleRow on={skipPlaylistResume.on} onToggle={() => void skipPlaylistResume.toggle()} hint={t('settings.skipPlaylistResumeHint')}>
        <span className="text-sm text-gray-300">{t('settings.skipPlaylistResume')}</span>
      </ToggleRow>
      <ToggleRow on={pauseWallpaperWithPlaylist.on} onToggle={() => void pauseWallpaperWithPlaylist.toggle()} hint={t('settings.pauseWithPlaylistHint')}>
        <span className="text-sm text-gray-300">{t('settings.pauseWithPlaylist')}</span>
      </ToggleRow>
      <Advanced inUse={freshProcessOnPathChange.on}>
        <ToggleRow on={freshProcessOnPathChange.on} onToggle={() => void freshProcessOnPathChange.toggle()} hint={t('settings.freshProcessOnPathChangeHint')}>
          <span className="text-sm text-gray-300">{t('settings.freshProcessOnPathChange')}</span>
        </ToggleRow>
      </Advanced>
    </div>
  )
}
