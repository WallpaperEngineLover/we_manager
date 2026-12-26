import { useEffect, useState } from 'react'
import { Wifi, WifiOff, ListVideo, Lock, Play, Pause, SkipForward } from 'lucide-react'
import { screenLabel } from '../../utils/screens'
import { useConfig, usePlaybackStates, usePlaylists } from '../../hooks/queries'
import { useWorkshopLock } from '../../hooks/useWorkshopLock'
import { t } from '../../i18n'

function useWallpapersPaused(): boolean {
  const [paused, setPaused] = useState(false)
  useEffect(() => {
    window.electronAPI.lanSync.get().then(({ status }) => { setPaused(status.wallpapersPaused) }).catch(() => {})
    return window.electronAPI.on.lanSyncStatus((status) => { setPaused(status.wallpapersPaused) })
  }, [])
  return paused
}

export default function StatusBar() {
  const wallpapersPaused = useWallpapersPaused()
  const [steamRunning, setSteamRunning] = useState(false)

  useEffect(() => {
    window.electronAPI.steam.isRunning().then(setSteamRunning).catch(() => { setSteamRunning(false) })

    return window.electronAPI.on.steamStatus(setSteamRunning)
  }, [])

  const steamBlocked = useConfig()?.steamBlocked ?? false
  const workshopLock = useWorkshopLock()
  const players = usePlaybackStates()
  const playlists = usePlaylists()

  const active = players.filter((p) => p.playlistId)

  return (
    <footer className="flex h-6 items-center gap-3 border-t border-fg/5 bg-chrome px-3 text-xs text-gray-500">
      <span className="flex items-center gap-1">
        {steamRunning ? (
          <>
            <Wifi size={12} className="text-green-500" />
            {t('status.steamConnected')}
          </>
        ) : (
          <>
            <WifiOff size={12} className={steamBlocked ? undefined : 'text-red-500'} />
            {t(steamBlocked ? 'status.steamBlocked' : 'status.steamOffline')}
          </>
        )}
      </span>

      {workshopLock?.locked && (
        <span className="flex items-center gap-1" title={t('workshopLock.statusBarTitle')}>
          <span className="h-3 w-px bg-fg/10" />
          <Lock size={12} className="text-amber-400" />
          {t('workshopLock.statusBar')}
        </span>
      )}

      {wallpapersPaused && (
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-px bg-fg/10" />
          <Pause size={12} className="text-amber-400" />
          {t('status.wallpapersPaused')}
          <button
            onClick={() => void window.electronAPI.lanSync.command('resumeWallpapers')}
            title={t('common.resume')}
            className="text-gray-400 hover:text-gray-200"
          >
            <Play size={11} />
          </button>
        </span>
      )}

      {active.map((playback) => (
        <span key={playback.screen} className="flex items-center gap-1.5">
          <span className="h-3 w-px bg-fg/10" />
          <ListVideo size={12} className="text-accent-400" />
          {playlists.find((p) => p.id === playback.playlistId)?.title ?? t('status.playlist')}
          {playback.screen !== '*' && <span className="text-gray-600">{t('status.onScreen', { screen: screenLabel(playback.screen) })}</span>}
          <button
            onClick={() =>
              void (playback.isPlaying
                ? window.electronAPI.playlist.pause([playback.screen])
                : window.electronAPI.playlist.resume([playback.screen]))
            }
            title={playback.isPlaying ? t('common.pause') : t('common.resume')}
            className="text-gray-400 hover:text-gray-200"
          >
            {playback.isPlaying ? <Pause size={11} /> : <Play size={11} />}
          </button>
          <button
            onClick={() => void window.electronAPI.playlist.next([playback.screen])}
            title={t('common.next')}
            className="text-gray-400 hover:text-gray-200"
          >
            <SkipForward size={11} />
          </button>
        </span>
      ))}
    </footer>
  )
}
