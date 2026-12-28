import type { Playlist, PlaylistItem } from '@shared/types'
import {
  dayOfWeekEnds,
  daytimeEnds,
  isScheduledMode,
  logonIndex,
  scheduledIndexNow,
  type ScheduledMode
} from '@shared/playlistSchedule'
import { compatStatus } from '@shared/compat'
import { activeDayNight, dayNightItems, isNightAt } from '@shared/dayNight'
import { getWallpaper } from './library.service'
import { getFavoriteItemIds } from './steam.service'
import { loginSessionToken } from '../utils/loginSession'
import { wallpaperIsOnDisk } from '../utils/projectJson'
import { desktopIsDark } from '../utils/desktopTheme'
import { store } from './playlist-store'

export function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

export function clockMode(playlist: Playlist): ScheduledMode | null {
  const mode = playlist.settings.mode
  return isScheduledMode(mode) && playlist.items.length > 1 ? mode : null
}

export function playlistNight(playlist: Playlist): boolean | undefined {
  const settings = activeDayNight(playlist.settings)
  if (!settings) return undefined
  const dark = settings.source === 'theme' && desktopIsDark()
  return isNightAt(settings, new Date(), dark)
}

export function fixedOrder(playlist: Playlist): boolean {
  return clockMode(playlist) !== null || (playlist.settings.mode === 'logon' && playlist.items.length > 1)
}

export function firstWeekday(): number {
  const tag = [process.env.LC_ALL, process.env.LC_TIME, process.env.LANG].find((v) => v)
  const name = tag?.split('.')[0].split('@')[0].replace('_', '-')
  if (!name || name === 'C' || name === 'POSIX') return 0
  try {
    const locale = new Intl.Locale(name) as Intl.Locale & { getWeekInfo?: () => { firstDay: number } }
    return (locale.getWeekInfo?.().firstDay ?? 7) % 7
  } catch {
    return 0
  }
}

export function wallpaperAt(playlist: Playlist, index: number): string | null {
  return playlist.items[index]?.wallpaperId ?? null
}

export function clockIndex(playlist: Playlist, mode: ScheduledMode, now = new Date()): number {
  const ends =
    mode === 'daytime'
      ? daytimeEnds(playlist.items.map((item) => (item.endMinute ?? 0) / 1440))
      : dayOfWeekEnds(playlist.items.length)
  return Math.min(scheduledIndexNow(ends, mode, now, firstWeekday()), playlist.items.length - 1)
}

export function clockIndexNow(playlist: Playlist): number | null {
  const mode = clockMode(playlist)
  return mode ? clockIndex(playlist, mode) : null
}

export function logonItem(playlist: Playlist, count: number): number {
  const saved = store.get('logon')
  const entry = logonIndex(saved[playlist.id], count, loginSessionToken())
  if (saved[playlist.id]?.index !== entry.index || saved[playlist.id]?.session !== entry.session) {
    store.set('logon', { ...saved, [playlist.id]: entry })
  }
  return entry.index
}

export function buildOrder(playlist: Playlist, night = playlistNight(playlist)): string[] {
  const listed = night === undefined ? playlist.items : dayNightItems(playlist.items, night)
  if (fixedOrder(playlist)) return listed.map((i) => i.wallpaperId)
  if (playlist.settings.randomize) {
    return shuffle(listed.map((i) => i.wallpaperId))
  }
  const items = [...listed]
  switch (playlist.settings.sortBy) {
    case 'title':
      items.sort((a, b) => {
        const wa = getWallpaper(a.wallpaperId)
        const wb = getWallpaper(b.wallpaperId)
        return (wa?.title ?? '').localeCompare(wb?.title ?? '')
      })
      break
    case 'createdAt':
      items.sort((a, b) => {
        const wa = getWallpaper(a.wallpaperId)
        const wb = getWallpaper(b.wallpaperId)
        return (wa?.createdAt ?? 0) - (wb?.createdAt ?? 0)
      })
      break
    default:
      break
  }
  return items.map((i) => i.wallpaperId)
}

export function itemVolume(playlist: Playlist, item?: PlaylistItem): number {
  return item?.volume ?? playlist.settings.defaultVolume
}

export function findItem(playlist: Playlist, wallpaperId: string): PlaylistItem | undefined {
  return playlist.items.find((i) => i.wallpaperId === wallpaperId)
}

/** Checked at every step so favorite changes apply on the next switch */
export function rotationFilter(playlist: Playlist, order: string[]): (id: string) => boolean {
  if (!playlist.settings.favoritesOnly) return () => true
  const favorites = new Set(getFavoriteItemIds())
  return order.some((id) => favorites.has(id)) ? (id) => favorites.has(id) : () => true
}

export function known(id: string): boolean {
  return compatStatus(getWallpaper(id)?.compat) !== 'crashes'
}

/** In the library and its files are there: a wallpaper on a drive that is not mounted keeps its entry */
export function available(id: string): boolean {
  const localPath = getWallpaper(id)?.localPath
  return !!localPath && wallpaperIsOnDisk(localPath)
}

export function anyPlayableIn(order: string[], inRotation: (id: string) => boolean): boolean {
  return order.some((id) => inRotation(id) && known(id) && available(id))
}

/** True when applyCurrent would not have skipped this item for good, so not showing it means the launch failed or its drive is missing */
export function wasPlayable(playlist: Playlist, order: string[], id: string): boolean {
  const inRotation = rotationFilter(playlist, order)
  return getWallpaper(id) !== null && inRotation(id) && (known(id) || !anyPlayableIn(order, inRotation))
}
