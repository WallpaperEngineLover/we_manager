import { activeDayNight, DAY_NIGHT_SOURCES, dayNightMinutes, type DayNightSettings } from './dayNight'
import { asList, asNumber, asRecord, asRecords, asText, type JsonRecord } from './jsonValues'
import { clamp } from './math'
import { WE_TRANSITIONS, isWeTransition } from './weTransitions'
import { isWeConfig, mostAppRulesFirst, weGenerals } from './weConfig'
import {
  OWN_TRANSITIONS,
  PLAYLIST_MODES,
  PLAYLIST_SORTS,
  TRANSITION_DURATIONS,
  type PlaylistItem,
  type PlaylistSettings,
  type TransitionDuration,
  type TransitionMode
} from './types'

const PLAYLIST_FILE_TYPE = 'we-manager-playlists'
const PLAYLIST_FILE_VERSION = 1

export const DEFAULT_PLAYLIST_SETTINGS: PlaylistSettings = {
  randomize: false,
  sortBy: 'manual',
  defaultDurationSec: 600,
  finishVideos: false,
  defaultVolume: 100
}

const WE_DEFAULT_DELAY_MIN = 60

const OWN_TO_WE_TRANSITION: Partial<Record<TransitionMode, string>> = {
  fade: '0',
  'slide-left': '3',
  'slide-right': '3',
  'wipe-left': '5',
  'wipe-right': '5',
  zoom: '13'
}

export type PlaylistFileKind = 'we-manager' | 'wallpaper-engine'

export interface IncomingItem extends Omit<PlaylistItem, 'wallpaperId'> {
  wallpaperId?: string
  file?: string
}

export interface IncomingPlaylist {
  title: string
  settings: PlaylistSettings
  items: IncomingItem[]
  neverChanges?: boolean
}

export interface ParsedPlaylistFile {
  kind: PlaylistFileKind
  playlists: IncomingPlaylist[]
}

export interface PlaylistImportResult {
  kind: PlaylistFileKind
  imported: { id: string; title: string; count: number }[]
  skipped: number
  already: number
  missingIds: string[]
  unmatched: number
  neverTitles: string[]
  repeatTitles: string[]
  folders?: number
}

export interface FolderPlaylist {
  folderId: string
  title: string
  count: number
  exists: boolean
}

export interface FolderRestore {
  removed: number
  report: PlaylistImportResult
}

export const leftSomethingOut = (r: PlaylistImportResult): boolean =>
  r.skipped > 0 || r.missingIds.length > 0 || r.unmatched > 0 || r.neverTitles.length > 0 || r.repeatTitles.length > 0

export interface PlaylistExportResult {
  format: PlaylistFileKind
  path: string
  title: string
  leftOut: number
  backup?: string
}

export interface ExportItem {
  file: string
  endMinute?: number
  night?: boolean
}

export class PlaylistFileError extends Error {
  constructor(readonly reason: 'unknown' | 'newer') {
    super(reason)
  }
}

const oneOf = <T extends string>(list: readonly T[], v: unknown): T | undefined => list.find((entry) => entry === v)

const COPY_NUMBER = / \(\d+\)$/

export function isNumberedCopy(title: string, of: string): boolean {
  return title.startsWith(of) && title.slice(of.length).replace(COPY_NUMBER, '') === ''
}

export function uniqueTitle(title: string, taken: Set<string>): string {
  if (!taken.has(title)) return title
  let n = 2
  while (taken.has(`${title} (${n})`)) n++
  return `${title} (${n})`
}

function ownTransition(v: unknown): TransitionMode | undefined {
  return typeof v === 'string' && isWeTransition(v) ? v : oneOf(OWN_TRANSITIONS, v)
}

export function ownSettings(raw: unknown): PlaylistSettings {
  const r = asRecord(raw) ?? {}
  const settings: PlaylistSettings = { ...DEFAULT_PLAYLIST_SETTINGS }
  const mode = oneOf(PLAYLIST_MODES, r.mode)
  const transition = ownTransition(r.transition)
  const transitionDuration = oneOf(TRANSITION_DURATIONS, r.transitionDuration)
  const duration = asNumber(r.defaultDurationSec)
  const volume = asNumber(r.defaultVolume)
  if (mode) settings.mode = mode
  if (transition) settings.transition = transition
  if (transitionDuration) settings.transitionDuration = transitionDuration
  if (duration !== undefined) settings.defaultDurationSec = Math.max(1, Math.round(duration))
  if (volume !== undefined) settings.defaultVolume = clamp(Math.round(volume), 0, 100)
  settings.sortBy = oneOf(PLAYLIST_SORTS, r.sortBy) ?? settings.sortBy
  settings.randomize = r.randomize === true
  settings.finishVideos = r.finishVideos === true
  if (r.favoritesOnly === true) settings.favoritesOnly = true
  const dayNight = asRecord(r.dayNight)
  if (dayNight) settings.dayNight = dayNightSettings(dayNight, dayNight.source, readPlace(dayNight))
  return settings
}

type Place = Required<Pick<DayNightSettings, 'latitude' | 'longitude'>>

function readPlace(r: JsonRecord | null): Place | null {
  const latitude = asNumber(r?.latitude)
  const longitude = asNumber(r?.longitude)
  return latitude !== undefined && longitude !== undefined ? { latitude, longitude } : null
}

function dayNightSettings(r: JsonRecord, source: unknown, place: Place | null): DayNightSettings {
  return {
    source: oneOf(DAY_NIGHT_SOURCES, source) ?? 'times',
    sunrise: dayNightMinutes(r.sunrise),
    sunset: dayNightMinutes(r.sunset),
    ...place
  }
}

export function ownItem(raw: JsonRecord): PlaylistItem | null {
  const wallpaperId = asText(raw.wallpaperId)
  if (!wallpaperId) return null
  const item: PlaylistItem = { wallpaperId }
  const volume = asNumber(raw.volume)
  const duration = asNumber(raw.durationSec)
  const end = asNumber(raw.endMinute)
  if (volume !== undefined) item.volume = clamp(Math.round(volume), 0, 100)
  if (duration !== undefined && duration >= 1) item.durationSec = Math.round(duration)
  if (end !== undefined) item.endMinute = clamp(Math.round(end), 0, 1440)
  if (raw.night === true) item.night = true
  return item
}

function readOwnFile(data: JsonRecord): IncomingPlaylist[] {
  if ((asNumber(data.version) ?? 0) > PLAYLIST_FILE_VERSION) throw new PlaylistFileError('newer')
  return asRecords(data.playlists).map((p) => ({
    title: asText(p.title) ?? '',
    settings: ownSettings(p.settings),
    items: asRecords(p.items).map(ownItem).filter((i) => i !== null)
  }))
}

export function buildOwnFile(
  playlists: { title: string; settings: PlaylistSettings; items: (PlaylistItem & { title?: string })[] }[]
): JsonRecord {
  return { type: PLAYLIST_FILE_TYPE, version: PLAYLIST_FILE_VERSION, playlists }
}

function fromWeTransition(v: unknown): TransitionMode | undefined {
  if (typeof v === 'boolean') return v ? 'we-fade' : 'none'
  if (v === 'none') return 'none'
  if (v === 'random') return 'we-random'
  const id = typeof v === 'string' && /^-?\d+$/.test(v) ? Number(v) : asNumber(v)
  if (id === undefined) return undefined
  // negative ids are WE's "no transition" variants
  if (id < 0) return 'none'
  const entry = WE_TRANSITIONS[Math.min(Math.trunc(id), WE_TRANSITIONS.length - 1)]
  return `we-${entry.name}`
}

function nearestDuration(ms: number): TransitionDuration {
  return TRANSITION_DURATIONS.reduce((best, next) => (Math.abs(Number(next) - ms) < Math.abs(Number(best) - ms) ? next : best))
}

// WE 2.9: "daynight" holds the timing of both lists in daynighttiming (timer unless logon or never)
function fromWeSettings(raw: unknown, place: Place | null): PlaylistSettings {
  const r = asRecord(raw) ?? {}
  const delay = asNumber(r.delay)
  const dayNight = r.mode === 'daynight'
  const settings: PlaylistSettings = {
    ...DEFAULT_PLAYLIST_SETTINGS,
    mode: dayNight ? (r.daynighttiming === 'logon' ? 'logon' : 'timer') : (oneOf(PLAYLIST_MODES, r.mode) ?? 'timer'),
    randomize: r.order === 'random',
    defaultDurationSec: Math.max(1, Math.round((delay && delay > 0 ? delay : WE_DEFAULT_DELAY_MIN) * 60)),
    finishVideos: r.videosequence === true
  }
  if (dayNight) settings.dayNight = dayNightSettings(r, r.daynightsource, place)
  const transition = fromWeTransition(r.transition)
  if (transition) settings.transition = transition
  const time = asNumber(r.transitiontime)
  if (transition && transition !== 'none' && time !== undefined) settings.transitionDuration = nearestDuration(time)
  return settings
}

function fromWeItem(raw: unknown): IncomingItem | null {
  if (typeof raw === 'string') return raw ? { file: raw } : null
  const record = asRecord(raw)
  const file = asText(record?.file)
  if (!file) return null
  const end = asNumber(record?.daytimeend)
  const item: IncomingItem = end !== undefined && end > 0 ? { file, endMinute: clamp(Math.round(end * 1440), 0, 1440) } : { file }
  if (record?.tag === 'night') item.night = true
  return item
}

// general.user.geolocation, the place a location sourced day / night playlist follows
function weGeolocation(general: JsonRecord): Place | null {
  return readPlace(asRecord(asRecord(general.user)?.geolocation))
}

function monitorPlaylists(general: JsonRecord): JsonRecord[] {
  const selected = asRecord(asRecord(general.wallpaperconfig)?.selectedwallpapers) ?? {}
  return Object.values(selected)
    .map((monitor) => asRecord(asRecord(monitor)?.playlist))
    .filter((p) => p !== null)
}

function readWeConfig(data: JsonRecord): IncomingPlaylist[] {
  // app rules find playlists by name, so those of the profile they come from get the names first
  const generals = mostAppRulesFirst(data)
  const raw = generals.flatMap((g) => {
    const saved = asRecords(g.playlists)
    const place = weGeolocation(g)
    // a user who never saved one only has it on the monitor playing it
    return (saved.length > 0 ? saved : monitorPlaylists(g).filter((p) => asList(p.items).length > 0)).map((p) => ({ p, place }))
  })

  const seen = new Set<string>()
  const playlists: IncomingPlaylist[] = []
  for (const { p, place } of raw) {
    const playlist: IncomingPlaylist = {
      title: asText(p.name) ?? '',
      settings: fromWeSettings(p.settings, place),
      items: asList(p.items).map(fromWeItem).filter((i) => i !== null)
    }
    const weSettings = asRecord(p.settings)
    if (weSettings?.mode === 'never' || (weSettings?.mode === 'daynight' && weSettings.daynighttiming === 'never')) {
      playlist.neverChanges = true
    }
    const key = JSON.stringify(playlist)
    if (seen.has(key)) continue
    seen.add(key)
    playlists.push(playlist)
  }
  return playlists
}

export function parsePlaylistFile(data: unknown): ParsedPlaylistFile {
  const record = asRecord(data)
  if (record?.type === PLAYLIST_FILE_TYPE) return { kind: 'we-manager', playlists: readOwnFile(record) }
  if (record && isWeConfig(record)) return { kind: 'wallpaper-engine', playlists: readWeConfig(record) }
  throw new PlaylistFileError('unknown')
}

function toWeTransition(transition: TransitionMode | undefined): string | undefined {
  if (transition === undefined || transition === 'none') return transition
  if (transition === 'we-random') return 'random'
  const we = WE_TRANSITIONS.find((entry) => `we-${entry.name}` === transition)
  return we ? String(we.id) : OWN_TO_WE_TRANSITION[transition]
}

export function toWePlaylist(name: string, settings: PlaylistSettings, items: ExportItem[]): JsonRecord {
  const mode = settings.mode ?? 'timer'
  const transition = toWeTransition(settings.transition)
  const dayNight = activeDayNight(settings)
  const weSettings: JsonRecord = {
    delay: Math.max(1, Math.round(settings.defaultDurationSec / 60)),
    mode: dayNight ? 'daynight' : mode,
    order: settings.randomize ? 'random' : 'sorted',
    updateonpause: false,
    videosequence: mode === 'timer' && settings.finishVideos === true
  }
  if (transition !== undefined) {
    weSettings.transition = transition
    weSettings.transitiontime = Number(settings.transitionDuration ?? 1000)
  }
  if (dayNight) {
    weSettings.daynighttiming = mode
    if (dayNight.source !== 'times') weSettings.daynightsource = dayNight.source
    weSettings.sunrise = dayNight.sunrise
    weSettings.sunset = dayNight.sunset
  }
  return {
    items: items.map(({ file, endMinute, night }) => {
      if (dayNight) return night ? { file, tag: 'night' } : file
      return mode === 'daytime' && endMinute ? { file, daytimeend: endMinute / 1440 } : file
    }),
    name,
    settings: weSettings
  }
}

export function sunPlace(settings: PlaylistSettings): Place | null {
  const dayNight = activeDayNight(settings)
  return dayNight?.source === 'location' ? readPlace({ ...dayNight }) : null
}

/**
 * Every user profile gets it, Wallpaper Engine may run as any of them. Playlists there follow the sun at the place of the
 * profile, one that has none yet takes `place`
 */
export function addToWeConfig(data: JsonRecord, playlist: JsonRecord, place: Place | null = null): string {
  const generals = weGenerals(data)
  let targets = generals.filter((g) => 'browser' in g || 'playlists' in g)
  if (targets.length === 0) targets = generals
  if (targets.length === 0) {
    const general: JsonRecord = {}
    data['~'] = { ...asRecord(data['~']), general }
    targets = [general]
  }
  const taken = new Set(targets.flatMap((g) => asRecords(g.playlists)).map((p) => String(p.name)))
  const name = uniqueTitle(String(playlist.name), taken)
  for (const general of targets) {
    general.playlists = [...asList(general.playlists), { ...playlist, name }]
    if (place && !weGeolocation(general)) general.user = { ...asRecord(general.user), geolocation: { ...place } }
  }
  return name
}
