import { useState, type InputHTMLAttributes } from 'react'
import clsx from 'clsx'
import { ArrowDownWideNarrow, CalendarClock, Film, Heart, MoonStar, Shuffle } from 'lucide-react'
import { DAY_NIGHT_SOURCES, type DayNightSettings, type DayNightSource } from '@shared/dayNight'
import { isScheduledMode } from '@shared/playlistSchedule'
import type { PlaylistMode, PlaylistSettings, TransitionDuration, TransitionMode } from '@shared/types'
import { formatMinute, minutesOf } from '@shared/schedule'
import type { MessageKey } from '@shared/i18n'
import { compactInputClass } from '../common/inputClass'
import Toggle from '../common/Toggle'
import { CHOICE_FLAGS, optionLabel } from '../../constants/engineFlags'
import type { usePlaylists } from '../../hooks/queries'
import { t } from '../../i18n'
import { blurOnEnter } from '../../utils/dom'
import { clamp } from '../../utils/math'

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

const SOURCE_LABELS: Record<DayNightSource, MessageKey> = {
  times: 'playlist.dayNightTimes',
  theme: 'playlist.dayNightTheme',
  location: 'playlist.dayNightLocation'
}

const DEFAULT_DAY_NIGHT: DayNightSettings = { source: 'times', sunrise: 7 * 60, sunset: 19 * 60 }

interface DayNightFieldProps extends Pick<InputHTMLAttributes<HTMLInputElement>, 'type' | 'step' | 'min' | 'max'> {
  label: string
  saved: string
  commit: (text: string) => void
}

function DayNightField({ label, saved, commit, ...input }: DayNightFieldProps) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <label className="flex items-center gap-2 text-xs text-gray-400">
      {label}
      <input
        {...input}
        value={draft ?? saved}
        onChange={(e) => { setDraft(e.target.value) }}
        onBlur={(e) => {
          if (draft !== null && draft !== saved && !e.currentTarget.validity.badInput) commit(draft)
          setDraft(null)
        }}
        onKeyDown={blurOnEnter}
        className={clsx(input.type === 'number' && 'w-24', compactInputClass)}
      />
    </label>
  )
}

function DayNightControls({ value, update }: { value: DayNightSettings; update: (next: DayNightSettings) => void }) {
  return (
    <>
      <label className="flex items-center gap-2 text-xs text-gray-400">
        {t('playlist.dayNightSource')}
        <select value={value.source} onChange={(e) => update({ ...value, source: e.target.value as DayNightSource })} className={compactInputClass}>
          {DAY_NIGHT_SOURCES.map((source) => (
            <option key={source} value={source}>
              {t(SOURCE_LABELS[source])}
            </option>
          ))}
        </select>
      </label>
      {value.source === 'times' &&
        (['sunrise', 'sunset'] as const).map((key) => (
          <DayNightField
            key={key}
            label={t(key === 'sunrise' ? 'playlist.dayStarts' : 'playlist.nightStarts')}
            type="time"
            saved={formatMinute(value[key])}
            commit={(text) => {
              const minute = minutesOf(text)
              if (minute !== undefined) update({ ...value, [key]: minute })
            }}
          />
        ))}
      {value.source === 'location' &&
        (['latitude', 'longitude'] as const).map((key) => {
          const limit = key === 'latitude' ? 90 : 180
          return (
            <DayNightField
              key={key}
              label={t(key === 'latitude' ? 'playlist.latitude' : 'playlist.longitude')}
              type="number"
              step={0.01}
              min={-limit}
              max={limit}
              saved={String(value[key] ?? '')}
              commit={(text) => { update({ ...value, [key]: text === '' ? undefined : clamp(Number(text), -limit, limit) }) }}
            />
          )
        })}
    </>
  )
}

interface Props {
  playlist: ReturnType<typeof usePlaylists>[number]
  mode: PlaylistMode
  favoriteCount: number
  updateSettings: (patch: Partial<PlaylistSettings>) => Promise<void>
}

export default function PlaylistSettingsBar({ playlist: activePlaylist, mode, favoriteCount, updateSettings }: Props) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-4">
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
            className={compactInputClass}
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
          className={`w-20 ${compactInputClass}`}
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
          className={compactInputClass}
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
            className={compactInputClass}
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

      <label className="flex items-center gap-2 text-xs text-gray-400">
        <CalendarClock size={12} />
        {t('playlist.mode')}
        <select
          value={mode}
          onChange={(e) => void updateSettings({ mode: e.target.value as PlaylistMode })}
          className={compactInputClass}
        >
          {MODE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {t(o.label)}
            </option>
          ))}
        </select>
      </label>

      {!isScheduledMode(mode) && (
        <>
          <label className="flex items-center gap-2 text-xs text-gray-400" title={t('playlist.dayNightHint')}>
            <Toggle
              on={!!activePlaylist.settings.dayNight}
              onClick={() =>
                void updateSettings({ dayNight: activePlaylist.settings.dayNight ? undefined : DEFAULT_DAY_NIGHT })
              }
            />
            <MoonStar size={12} />
            {t('playlist.dayNight')}
          </label>
          {activePlaylist.settings.dayNight && (
            <DayNightControls value={activePlaylist.settings.dayNight} update={(dayNight) => void updateSettings({ dayNight })} />
          )}
        </>
      )}

      {mode !== 'timer' && (
        <p className="basis-full text-xs text-gray-600">{t(MODE_HINTS[mode])}</p>
      )}
    </div>
  )
}
