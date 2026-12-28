import type { InputHTMLAttributes } from 'react'
import clsx from 'clsx'
import { ArrowDownWideNarrow, CalendarClock, Film, Heart, MoonStar, Shuffle } from 'lucide-react'
import { DAY_NIGHT_SOURCES, type DayNightSettings, type DayNightSource } from '@shared/dayNight'
import { isScheduledMode } from '@shared/playlistSchedule'
import type { PlaylistMode, PlaylistSettings, TransitionDuration, TransitionMode } from '@shared/types'
import { formatMinute, minutesOf } from '@shared/schedule'
import type { MessageKey } from '@shared/i18n'
import { Options } from '../common/FormFields'
import { compactInputClass } from '../common/inputClass'
import Toggle from '../common/Toggle'
import { CHOICE_FLAGS, optionLabel } from '../../constants/engineFlags'
import type { usePlaylists } from '../../hooks/queries'
import { t } from '../../i18n'
import { usePersistentState } from '../../hooks/usePersistentState'
import { clamp } from '../../utils/math'
import DraftInput from '../common/DraftInput'
import VolumeSlider from './VolumeSlider'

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

function DayNightField({ label, ...input }: DayNightFieldProps) {
  return (
    <label className="flex items-center gap-2 text-xs text-gray-400">
      {label}
      <DraftInput {...input} className={clsx(input.type === 'number' && 'w-24', compactInputClass)} />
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

export default function PlaylistSettingsBar({ playlist, mode, favoriteCount, updateSettings }: Props) {
  const { settings } = playlist
  // times and place of the playlists it is switched off for
  const [switchedOff, setSwitchedOff] = usePersistentState<Record<string, DayNightSettings>>('we-playlist-day-night-off', {})

  function toggleDayNight() {
    const { [playlist.id]: before, ...others } = switchedOff
    setSwitchedOff(settings.dayNight ? { ...others, [playlist.id]: settings.dayNight } : others)
    void updateSettings({ dayNight: settings.dayNight ? undefined : (before ?? DEFAULT_DAY_NIGHT) })
  }

  return (
    <div className="mt-3 flex flex-wrap items-center gap-4">
      {mode === 'timer' && (
        <>
      <label className="flex items-center gap-2 text-xs text-gray-400">
        <Toggle on={settings.randomize} onClick={() => void updateSettings({ randomize: !settings.randomize })} />
        <Shuffle size={12} />
        {t('playlist.randomize')}
      </label>

      {!settings.randomize && (
        <label className="flex items-center gap-2 text-xs text-gray-400">
          <ArrowDownWideNarrow size={12} />
          {t('playlist.sortBy')}
          <select
            value={settings.sortBy}
            onChange={(e) =>
              void updateSettings({ sortBy: e.target.value as PlaylistSettings['sortBy'] })
            }
            className={compactInputClass}
          >
            <Options options={SORT_OPTIONS} text={t} />
          </select>
        </label>
      )}

      <label className="flex items-center gap-2 text-xs text-gray-400">
        {t('playlist.duration')}
        <DraftInput
          type="number"
          min={1}
          saved={String(settings.defaultDurationSec)}
          commit={(text) => { if (text !== '') void updateSettings({ defaultDurationSec: Math.max(1, Number(text)) }) }}
          className={`w-20 ${compactInputClass}`}
        />
        {t('playlist.seconds')}
      </label>

      <label
        className="flex items-center gap-2 text-xs text-gray-400"
        title={t('playlist.finishVideosHint')}
      >
        <Toggle on={!!settings.finishVideos} onClick={() => void updateSettings({ finishVideos: !settings.finishVideos })} />
        <Film size={12} />
        {t('playlist.finishVideos')}
      </label>

        </>
      )}

      <label className="flex items-center gap-2 text-xs text-gray-400" title={t('playlist.transitionHint')}>
        {t('playlist.transition')}
        <select
          value={settings.transition ?? ''}
          onChange={(e) =>
            void updateSettings({ transition: (e.target.value || undefined) as TransitionMode | undefined })
          }
          className={compactInputClass}
        >
          <option value="">{t('playlist.transitionGlobal')}</option>
          <Options options={CHOICE_FLAGS.find((flag) => flag.key === 'transition')?.options ?? []} text={optionLabel} />
        </select>
        {settings.transition && settings.transition !== 'none' && (
          <select
            value={settings.transitionDuration ?? ''}
            onChange={(e) =>
              void updateSettings({
                transitionDuration: (e.target.value || undefined) as TransitionDuration | undefined
              })
            }
            className={compactInputClass}
          >
            <option value="">{t('playlist.transitionGlobal')}</option>
            <Options options={CHOICE_FLAGS.find((flag) => flag.key === 'transitionDuration')?.options ?? []} text={optionLabel} />
          </select>
        )}
      </label>

      <label
        className="flex items-center gap-2 text-xs text-gray-400"
        title={t('playlist.favoritesOnlyHint')}
      >
        <Toggle on={!!settings.favoritesOnly} onClick={() => void updateSettings({ favoritesOnly: !settings.favoritesOnly })} />
        <Heart size={12} />
        {t('playlist.favoritesOnly')}
        {settings.favoritesOnly && (
          <span className={favoriteCount === 0 ? 'text-amber-400' : 'text-gray-600'}>
            {favoriteCount === 0
              ? t('playlist.favoritesOnlyNone')
              : t('playlist.favoritesOnlyCount', { favorites: favoriteCount, total: playlist.items.length })}
          </span>
        )}
      </label>

      <label className="flex items-center gap-2 text-xs text-gray-400">
        {t('playlist.defaultVolume')}
        <VolumeSlider value={settings.defaultVolume} onSave={(defaultVolume) => updateSettings({ defaultVolume })} />
      </label>

      <label className="flex items-center gap-2 text-xs text-gray-400">
        <CalendarClock size={12} />
        {t('playlist.mode')}
        <select
          value={mode}
          onChange={(e) => void updateSettings({ mode: e.target.value as PlaylistMode })}
          className={compactInputClass}
        >
          <Options options={MODE_OPTIONS} text={t} />
        </select>
      </label>

      {!isScheduledMode(mode) && (
        <>
          <label className="flex items-center gap-2 text-xs text-gray-400" title={t('playlist.dayNightHint')}>
            <Toggle
              on={!!settings.dayNight}
              onClick={toggleDayNight}
            />
            <MoonStar size={12} />
            {t('playlist.dayNight')}
          </label>
          {settings.dayNight && (
            <DayNightControls value={settings.dayNight} update={(dayNight) => void updateSettings({ dayNight })} />
          )}
        </>
      )}

      {mode !== 'timer' && (
        <p className="basis-full text-xs text-gray-600">{t(MODE_HINTS[mode])}</p>
      )}
    </div>
  )
}
