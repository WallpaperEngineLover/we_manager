import { ArrowDownWideNarrow, CalendarClock, Film, Heart, Shuffle } from 'lucide-react'
import type { PlaylistMode, PlaylistSettings, TransitionDuration, TransitionMode } from '@shared/types'
import type { MessageKey } from '@shared/i18n'
import Toggle from '../common/Toggle'
import { CHOICE_FLAGS, optionLabel } from '../../constants/engineFlags'
import type { usePlaylists } from '../../hooks/queries'
import { t } from '../../i18n'

const MODE_OPTIONS: { value: PlaylistMode; label: MessageKey }[] = [
  { value: 'timer', label: 'playlist.modeTimer' },
  { value: 'daytime', label: 'playlist.modeDaytime' },
  { value: 'dayofweek', label: 'playlist.modeDayOfWeek' },
  { value: 'logon', label: 'playlist.modeLogon' }
]

const MODE_HINTS: Record<Exclude<PlaylistMode, 'timer'>, MessageKey> = {
  daytime: 'playlist.modeDaytimeHint',
  dayofweek: 'playlist.modeDayOfWeekHint',
  logon: 'playlist.modeLogonHint'
}

const SORT_OPTIONS: { value: PlaylistSettings['sortBy']; label: MessageKey }[] = [
  { value: 'manual', label: 'playlist.sortManual' },
  { value: 'title', label: 'playlist.sortTitle' },
  { value: 'createdAt', label: 'playlist.sortAdded' }
]


interface Props {
  playlist: ReturnType<typeof usePlaylists>[number]
  mode: PlaylistMode
  favoriteCount: number
  updateSettings: (patch: Partial<PlaylistSettings>) => Promise<void>
}

export default function PlaylistSettingsBar({ playlist: activePlaylist, mode, favoriteCount, updateSettings }: Props) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-4">
      <label className="flex items-center gap-2 text-xs text-gray-400">
        <CalendarClock size={12} />
        {t('playlist.mode')}
        <select
          value={mode}
          onChange={(e) => void updateSettings({ mode: e.target.value as PlaylistMode })}
          className="rounded bg-fg/5 px-2 py-1 text-gray-200 outline-none focus:ring-1 focus:ring-accent-500"
        >
          {MODE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {t(o.label)}
            </option>
          ))}
        </select>
      </label>
      {mode !== 'timer' && (
        <p className="basis-full text-xs text-gray-600">{t(MODE_HINTS[mode])}</p>
      )}

      {mode === 'timer' && (
        <>
      <label className="flex items-center gap-2 text-xs text-gray-400">
        <Toggle on={activePlaylist.settings.randomize} onClick={() => void updateSettings({ randomize: !activePlaylist.settings.randomize })} />
        <Shuffle size={12} />
        {t('playlist.randomize')}
      </label>

      {!activePlaylist.settings.randomize && (
        <label className="flex items-center gap-2 text-xs text-gray-400">
          <ArrowDownWideNarrow size={12} />
          {t('playlist.sortBy')}
          <select
            value={activePlaylist.settings.sortBy}
            onChange={(e) =>
              void updateSettings({ sortBy: e.target.value as PlaylistSettings['sortBy'] })
            }
            className="rounded bg-fg/5 px-2 py-1 text-gray-200 outline-none focus:ring-1 focus:ring-accent-500"
          >
            {SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {t(o.label)}
              </option>
            ))}
          </select>
        </label>
      )}

      <label className="flex items-center gap-2 text-xs text-gray-400">
        {t('playlist.duration')}
        <input
          type="number"
          min={1}
          value={activePlaylist.settings.defaultDurationSec}
          onChange={(e) =>
            void updateSettings({ defaultDurationSec: Math.max(1, Number(e.target.value)) })
          }
          className="w-20 rounded bg-fg/5 px-2 py-1 text-gray-200 outline-none focus:ring-1 focus:ring-accent-500"
        />
        {t('playlist.seconds')}
      </label>

      <label
        className="flex items-center gap-2 text-xs text-gray-400"
        title={t('playlist.finishVideosHint')}
      >
        <Toggle on={!!activePlaylist.settings.finishVideos} onClick={() => void updateSettings({ finishVideos: !activePlaylist.settings.finishVideos })} />
        <Film size={12} />
        {t('playlist.finishVideos')}
      </label>

        </>
      )}

      <label className="flex items-center gap-2 text-xs text-gray-400" title={t('playlist.transitionHint')}>
        {t('playlist.transition')}
        <select
          value={activePlaylist.settings.transition ?? ''}
          onChange={(e) =>
            void updateSettings({ transition: (e.target.value || undefined) as TransitionMode | undefined })
          }
          className="rounded bg-fg/5 px-2 py-1 text-gray-200 outline-none focus:ring-1 focus:ring-accent-500"
        >
          <option value="">{t('playlist.transitionGlobal')}</option>
          {CHOICE_FLAGS.find((flag) => flag.key === 'transition')?.options.map((option) => (
            <option key={option.value} value={option.value}>
              {optionLabel(option.label)}
            </option>
          ))}
        </select>
        {activePlaylist.settings.transition && activePlaylist.settings.transition !== 'none' && (
          <select
            value={activePlaylist.settings.transitionDuration ?? ''}
            onChange={(e) =>
              void updateSettings({
                transitionDuration: (e.target.value || undefined) as TransitionDuration | undefined
              })
            }
            className="rounded bg-fg/5 px-2 py-1 text-gray-200 outline-none focus:ring-1 focus:ring-accent-500"
          >
            <option value="">{t('playlist.transitionGlobal')}</option>
            {CHOICE_FLAGS.find((flag) => flag.key === 'transitionDuration')?.options.map((option) => (
              <option key={option.value} value={option.value}>
                {optionLabel(option.label)}
              </option>
            ))}
          </select>
        )}
      </label>

      <label
        className="flex items-center gap-2 text-xs text-gray-400"
        title={t('playlist.favoritesOnlyHint')}
      >
        <Toggle on={!!activePlaylist.settings.favoritesOnly} onClick={() => void updateSettings({ favoritesOnly: !activePlaylist.settings.favoritesOnly })} />
        <Heart size={12} />
        {t('playlist.favoritesOnly')}
        {activePlaylist.settings.favoritesOnly && (
          <span className={favoriteCount === 0 ? 'text-amber-400' : 'text-gray-600'}>
            {favoriteCount === 0
              ? t('playlist.favoritesOnlyNone')
              : t('playlist.favoritesOnlyCount', { favorites: favoriteCount, total: activePlaylist.items.length })}
          </span>
        )}
      </label>

      <label className="flex items-center gap-2 text-xs text-gray-400">
        {t('playlist.defaultVolume')}
        <input
          type="range"
          min={0}
          max={100}
          value={activePlaylist.settings.defaultVolume}
          onChange={(e) => void updateSettings({ defaultVolume: Number(e.target.value) })}
          className="w-24 accent-accent-500"
        />
        <span className="w-8 text-gray-300">{activePlaylist.settings.defaultVolume}</span>
      </label>
    </div>
  )
}
