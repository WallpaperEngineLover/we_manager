import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Playlist } from '@shared/types'

const h = vi.hoisted(() => ({
  wallpapers: new Map<string, { localPath?: string; compat?: unknown }>(),
  missing: new Set<string>(),
  favorites: [] as string[],
  logon: {} as Record<string, unknown>,
  token: 'session-1',
  desktopDark: null as boolean | null
}))

vi.mock('./library.service', () => ({ getWallpaper: (id: string) => h.wallpapers.get(id) ?? null }))
vi.mock('./steam.service', () => ({ getFavoriteItemIds: () => h.favorites }))
vi.mock('electron', () => ({ nativeTheme: { shouldUseDarkColors: true } }))
vi.mock('../utils/platform', () => ({ desktopPrefersDark: () => h.desktopDark }))
vi.mock('../utils/projectJson', () => ({ wallpaperIsOnDisk: (dir: string) => !h.missing.has(dir) }))
vi.mock('../utils/loginSession', () => ({ loginSessionToken: () => h.token }))
vi.mock('./playlist-store', () => ({
  store: {
    get: () => h.logon,
    set: (_key: string, value: Record<string, unknown>) => { h.logon = value }
  }
}))

const order = await import('./playlist-order')

function playlist(patch: Record<string, unknown> = {}, ids = ['a', 'b', 'c'], items: Record<string, unknown>[] = []): Playlist {
  return {
    id: 'p1',
    title: 'P',
    items: ids.map((wallpaperId, i) => ({ wallpaperId, ...items[i] })),
    settings: { mode: 'timer', randomize: false, sortBy: 'manual', defaultVolume: 50, defaultDurationSec: 60, ...patch }
  } as unknown as Playlist
}

beforeEach(() => {
  h.wallpapers = new Map(['a', 'b', 'c'].map((id) => [id, { localPath: id }]))
  h.missing.clear()
  h.favorites = []
  h.logon = {}
  h.token = 'session-1'
})

describe('shuffle', () => {
  it('keeps every element and leaves the input alone', () => {
    const input = [1, 2, 3, 4, 5, 6]
    const out = order.shuffle(input)
    expect([...out].sort()).toEqual(input)
    expect(input).toEqual([1, 2, 3, 4, 5, 6])
  })
})

describe('playlistNight', () => {
  it('follows the dark theme of the desktop, the one of the app only when the desktop has none', () => {
    const byTheme = playlist({ dayNight: { source: 'theme', sunrise: 0, sunset: 0 } })
    h.desktopDark = false
    expect(order.playlistNight(byTheme)).toBe(false)
    h.desktopDark = true
    expect(order.playlistNight(byTheme)).toBe(true)
    h.desktopDark = null
    expect(order.playlistNight(byTheme)).toBe(true)
    expect(order.playlistNight(playlist())).toBeUndefined()
  })
})

describe('clock modes', () => {
  it('need two or more items', () => {
    expect(order.clockMode(playlist({ mode: 'daytime' }))).toBe('daytime')
    expect(order.clockMode(playlist({ mode: 'dayofweek' }))).toBe('dayofweek')
    expect(order.clockMode(playlist({ mode: 'daytime' }, ['a']))).toBeNull()
    expect(order.clockMode(playlist({ mode: 'timer' }))).toBeNull()
    expect(order.clockMode(playlist({ mode: 'logon' }))).toBeNull()
  })

  it('keep the item order fixed, as does logon with several items', () => {
    expect(order.fixedOrder(playlist({ mode: 'daytime' }))).toBe(true)
    expect(order.fixedOrder(playlist({ mode: 'logon' }))).toBe(true)
    expect(order.fixedOrder(playlist({ mode: 'logon' }, ['a']))).toBe(false)
    expect(order.fixedOrder(playlist({ mode: 'timer' }))).toBe(false)
  })

  it('pick the item whose part of the day it is', () => {
    const list = playlist({ mode: 'daytime' }, ['a', 'b', 'c'], [{ endMinute: 480 }, { endMinute: 1080 }, { endMinute: 1440 }])
    expect(order.clockIndex(list, 'daytime', new Date(2026, 0, 5, 3, 0))).toBe(0)
    expect(order.clockIndex(list, 'daytime', new Date(2026, 0, 5, 12, 0))).toBe(1)
    expect(order.clockIndex(list, 'daytime', new Date(2026, 0, 5, 23, 0))).toBe(2)
  })

  it('never goes past the last item', () => {
    const list = playlist({ mode: 'dayofweek' }, ['a', 'b'])
    for (let day = 5; day < 12; day++) {
      const index = order.clockIndex(list, 'dayofweek', new Date(2026, 0, day, 12, 0))
      expect(index).toBeGreaterThanOrEqual(0)
      expect(index).toBeLessThanOrEqual(1)
    }
  })
})

describe('buildOrder', () => {
  it('keeps the list order for clock modes and plain lists', () => {
    expect(order.buildOrder(playlist({ mode: 'daytime' }))).toEqual(['a', 'b', 'c'])
    expect(order.buildOrder(playlist())).toEqual(['a', 'b', 'c'])
  })

  it('shuffles when asked to', () => {
    expect([...order.buildOrder(playlist({ randomize: true }))].sort()).toEqual(['a', 'b', 'c'])
  })
})

describe('items', () => {
  it('know their volume and find themselves', () => {
    const list = playlist({ defaultVolume: 30 }, ['a', 'b'], [{ volume: 80 }, {}])
    expect(order.itemVolume(list, list.items[0])).toBe(80)
    expect(order.itemVolume(list, list.items[1])).toBe(30)
    expect(order.itemVolume(list)).toBe(30)
    expect(order.findItem(list, 'b')?.wallpaperId).toBe('b')
    expect(order.findItem(list, 'zzz')).toBeUndefined()
    expect(order.wallpaperAt(list, 1)).toBe('b')
    expect(order.wallpaperAt(list, 5)).toBeNull()
  })
})

describe('rotation', () => {
  it('lets everything through unless favorites only is on and something is a favorite', () => {
    const list = playlist({ favoritesOnly: true })
    expect(order.rotationFilter(playlist(), ['a', 'b'])('a')).toBe(true)
    expect(order.rotationFilter(list, ['a', 'b'])('a')).toBe(true)
    h.favorites = ['b']
    const filter = order.rotationFilter(list, ['a', 'b'])
    expect(filter('a')).toBe(false)
    expect(filter('b')).toBe(true)
  })

  it('counts a wallpaper that is in the library and does not crash as playable', () => {
    h.wallpapers.set('b', { localPath: 'b', compat: { status: 'crashes' } })
    expect(order.known('a')).toBe(true)
    expect(order.anyPlayableIn(['b'], () => true)).toBe(order.known('b'))
    expect(order.anyPlayableIn(['gone'], () => true)).toBe(false)
    expect(order.wasPlayable(playlist(), ['a', 'gone'], 'gone')).toBe(false)
    expect(order.wasPlayable(playlist(), ['a', 'b'], 'a')).toBe(true)
  })

  it('does not count one on a drive that is not mounted, which is still wanted once that is there', () => {
    h.missing.add('a')
    expect(order.available('a')).toBe(false)
    expect(order.available('b')).toBe(true)
    expect(order.anyPlayableIn(['a'], () => true)).toBe(false)
    expect(order.wasPlayable(playlist(), ['a', 'b'], 'a')).toBe(true)
  })
})

describe('logonItem', () => {
  it('stores the item of this login and keeps it for the session', () => {
    const list = playlist({ mode: 'logon' })
    const first = order.logonItem(list, 3)
    expect(first).toBeGreaterThanOrEqual(0)
    expect(order.logonItem(list, 3)).toBe(first)
    expect(Object.keys(h.logon)).toEqual(['p1'])
  })
})

describe('day and night playlists', () => {
  it('play the list for now, a clock mode plays every item', () => {
    const night = { source: 'times', sunrise: 0, sunset: 1 }
    const day = { source: 'times', sunrise: 600, sunset: 600 }
    const items = [{}, { night: true }, {}]
    const hour = new Date().getHours() * 60 + new Date().getMinutes()
    expect(order.buildOrder(playlist({ dayNight: day }, ['a', 'b', 'c'], items))).toEqual(['a', 'c'])
    expect(order.buildOrder(playlist({ dayNight: night }, ['a', 'b', 'c'], items))).toEqual(hour >= 1 ? ['b'] : ['a', 'c'])
    expect(order.clockMode(playlist({ mode: 'daytime', dayNight: day }))).toBe('daytime')
    expect(order.buildOrder(playlist({ mode: 'daytime', dayNight: day }, ['a', 'b', 'c'], items))).toEqual(['a', 'b', 'c'])
  })
})
