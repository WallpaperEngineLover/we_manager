import { Pause, Play, SkipBack, SkipForward, Square } from 'lucide-react'
import type { ScreenTarget } from '@shared/types'
import PrimaryButton from '../common/PrimaryButton'
import ScreenSelect from '../common/ScreenSelect'
import type { usePlaybackStates, usePlaylists } from '../../hooks/queries'
import { screenLabel } from '../../utils/screens'
import { t } from '../../i18n'

interface Props {
  playlist: ReturnType<typeof usePlaylists>[number]
  perScreen: boolean
  targets: ScreenTarget[]
  screen: ScreenTarget
  setScreen: (screen: ScreenTarget) => void
  isThisPlaylistActive: boolean
  isPlaying: boolean
  thisStates: ReturnType<typeof usePlaybackStates>
  error: string | null
  onPrevious: () => Promise<void>
  onPauseResume: () => Promise<void>
  onNext: () => Promise<void>
  onStop: () => Promise<void>
  onPlay: () => Promise<void>
}

export default function PlaylistTransport({
  playlist: activePlaylist,
  perScreen,
  targets,
  screen,
  setScreen,
  isThisPlaylistActive,
  isPlaying,
  thisStates,
  error,
  onPrevious: handlePrevious,
  onPauseResume: handlePauseResume,
  onNext: handleNext,
  onStop: handleStop,
  onPlay: handlePlay
}: Props) {
  return (
    <>
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-gray-100">{activePlaylist.title}</h2>
        <div className="flex items-center gap-2">
          {perScreen && (
            <ScreenSelect targets={targets} value={screen} onChange={setScreen} title={t('playlist.whichScreen')} />
          )}
          {isThisPlaylistActive ? (
            <>
              <button
                onClick={() => void handlePrevious()}
                title={t('playlist.previous')}
                className="rounded-lg bg-fg/5 p-2 text-gray-300 hover:bg-fg/10"
              >
                <SkipBack size={14} />
              </button>
              <button
                onClick={() => void handlePauseResume()}
                title={isPlaying ? t('common.pause') : t('common.resume')}
                className="rounded-lg bg-accent-600 p-2 text-white hover:bg-accent-500"
              >
                {isPlaying ? <Pause size={14} /> : <Play size={14} />}
              </button>
              <button
                onClick={() => void handleNext()}
                title={t('common.next')}
                className="rounded-lg bg-fg/5 p-2 text-gray-300 hover:bg-fg/10"
              >
                <SkipForward size={14} />
              </button>
              <button
                onClick={() => void handleStop()}
                title={t('playlist.stop')}
                className="rounded-lg bg-fg/5 p-2 text-gray-300 hover:bg-red-500/20 hover:text-red-400"
              >
                <Square size={14} />
              </button>
            </>
          ) : (
            <PrimaryButton
              onClick={() => void handlePlay()}
              disabled={activePlaylist.items.length === 0}
              icon={Play}
            >
              {t('playlist.play')}
            </PrimaryButton>
          )}
        </div>
      </div>
      {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
      {perScreen && isThisPlaylistActive && (
        <p className="mt-1 text-xs text-gray-500">
          {t('playlist.playingOn', { screens: thisStates.map((s) => screenLabel(s.screen)).join(', ') })}
        </p>
      )}
    </>
  )
}
