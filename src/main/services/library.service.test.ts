import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EngineFlags, WallpaperMeta } from '@shared/types'

const h = vi.hoisted(() => ({
  data: { wallpapers: {}, tags: [], folders: [], resolutionsVersion: 0, seen: {}, checkedAt: {} } as Record<string, unknown>,
  writes: [] as string[],
  steamRunning: false,
  steamFails: false,
  gone: new Set<string>(),
  asked: [] as string[][],
  filled: [] as string[][],
  forgotten: [] as string[],
  revalidated: [] as { id: string; onlyKnown?: boolean }[],
  releaseFill: null as (() => void) | null,
  stopped: null as (() => boolean) | null,
  learned: null as (() => void) | null,
  send: vi.fn<(channel: string) => void>()
}))

vi.mock('../utils/safeStore', () => {
  const open = () => ({
    path: '/tmp/library.json',
    get: (key: string) => h.data[key],
    set: (key: string, value: unknown) => {
      h.writes.push(key)
      h.data[key] = value
    }
  })
  return { openStore: open, openCacheStore: open }
})
vi.mock('../utils/paths', () => ({ getExtraLibraryRoots: () => [], getThumbnailsPath: () => '/tmp', getWorkshopPath: () => '/tmp' }))
vi.mock('../utils/localLibrary', () => ({ isWorkshopId: (id: string) => /^\d+$/.test(id), findLocalWallpapers: () => [], localWallpaperId: () => '' }))
vi.mock('../utils/contained', () => ({ containedPath: () => null }))
vi.mock('../utils/projectJson', () => ({ readProjectJsonSync: () => null }))
vi.mock('../utils/shaderCache', () => ({ isShaderCache: () => false }))
vi.mock('../utils/collections', () => ({ findAndMutate: () => false }))
vi.mock('../utils/hdr', () => ({ detectFeatures: () => ({}) }))
vi.mock('../utils/notifyWindow', () => ({ sendToRenderer: h.send }))
vi.mock('./config.service', () => ({ getSteamIdentity: () => ({}) }))
vi.mock('./playlist.service', () => ({ cleanupPlaylists: () => {} }))
vi.mock('./backup.service', () => ({ backupMatchesSource: () => false, hasBackupFiles: () => false }))
vi.mock('./workshop.service', () => ({
  getWorkshopDetails: () => null,
  getUnavailableWorkshopItems: async (ids: string[]) => {
    if (h.steamFails) throw new Error('rate limited')
    h.asked.push(ids)
    return new Set(ids.filter((id) => h.gone.has(id)))
  }
}))
vi.mock('../utils/videoDurationCache', () => ({
  cachedDuration: () => undefined,
  cachedCodec: () => undefined,
  forgetDuration: (id: string) => { h.forgotten.push(id) },
  pruneDurations: () => {},
  revalidateDuration: async (w: { id: string }, onlyKnown?: boolean) => {
    h.revalidated.push({ id: w.id, onlyKnown })
    return false
  },
  fillMissingDurations: (list: { id: string }[], _learned?: () => void, shouldStop?: () => boolean) => {
    h.filled.push(list.map((w) => w.id))
    h.stopped = shouldStop ?? null
    h.learned = _learned ?? null
    return new Promise<boolean>((resolve) => { h.releaseFill = () => resolve(false) })
  }
}))
vi.mock('./steam.service', () => ({
  isSteamRunning: () => h.steamRunning,
  getItemDownloadStatus: () => null,
  getSubscribedItems: () => [],
  isItemStuckNeverDownloaded: () => false,
  downloadItem: () => {}
}))

// the service keeps the wallpaper map in memory, so every test starts from a fresh import
async function boot() {
  vi.resetModules()
  return await import('./library.service')
}

// flags with global-only keys are what older versions stored
function meta(id: string, engineFlags?: EngineFlags): WallpaperMeta {
  return { id, title: id, engineFlags } as WallpaperMeta
}

function stored(): Record<string, WallpaperMeta> {
  return h.data.wallpapers as Record<string, WallpaperMeta>
}

describe('stored engine flags', () => {
  beforeEach(() => {
    h.data.wallpapers = {}
    h.writes.length = 0
  })

  it('drops global-only flags at startup and keeps the rest', async () => {
    h.data.wallpapers = {
      a: meta('a', { silent: true, windowed: true, audioInput: 'usb-mic' }),
      b: meta('b', { windowed: true }),
      c: meta('c', { silent: true })
    }
    const { initLibrary } = await boot()
    initLibrary()
    expect(stored().a.engineFlags).toEqual({ silent: true })
    expect(stored().b.engineFlags).toBeUndefined()
    expect(stored().c.engineFlags).toEqual({ silent: true })
    expect(h.writes).toEqual(['wallpapers'])
  })

  it('removes flags that only hold undefined values', async () => {
    h.data.wallpapers = { a: meta('a', { silent: undefined }) }
    const { initLibrary } = await boot()
    initLibrary()
    expect(stored().a.engineFlags).toBeUndefined()
  })

  it('does not write the store again once it is clean', async () => {
    h.data.wallpapers = { a: meta('a', { silent: true, windowed: true }), b: meta('b') }
    const { initLibrary } = await boot()
    initLibrary()
    h.writes.length = 0
    initLibrary()
    expect(h.writes).toEqual([])
  })

  it('strips global-only flags when a wallpaper is written', async () => {
    const { getWallpaper, upsertWallpaper } = await boot()
    upsertWallpaper(meta('a', { silent: false, kdeBackgroundLayer: true }))
    expect(getWallpaper('a')?.engineFlags).toEqual({ silent: false })
    upsertWallpaper(meta('b', { windowed: true }))
    expect(getWallpaper('b')?.engineFlags).toBeUndefined()
  })
})

const HOUR = 60 * 60 * 1000

function workshopItems(count: number): Record<string, WallpaperMeta> {
  const items: Record<string, WallpaperMeta> = {}
  for (let i = 1; i <= count; i++) {
    items[String(i)] = { id: String(i), title: String(i), source: 'workshop', localPath: `/w/${i}` } as WallpaperMeta
  }
  return items
}

describe('unavailable check', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    h.data.wallpapers = workshopItems(3)
    h.data.checkedAt = {}
    h.steamRunning = true
    h.steamFails = false
    h.gone = new Set()
    h.asked = []
  })

  afterEach(() => {
    vi.useRealTimers()
    h.steamRunning = false
  })

  it('asks about every id the first time and flags the missing one', async () => {
    h.gone = new Set(['2'])
    const { checkUnavailableWallpapers } = await boot()
    const result = await checkUnavailableWallpapers()
    expect(h.asked).toEqual([['1', '2', '3']])
    expect(result).toMatchObject({ checked: 3, unavailable: 1, changed: true, failed: false })
    expect(stored()['2'].unavailable).toBe(true)
  })

  it('does not ask again within a day, then asks again', async () => {
    const { checkUnavailableWallpapers } = await boot()
    await checkUnavailableWallpapers()
    vi.setSystemTime(Date.now() + 3 * 60 * 1000)
    const quiet = await checkUnavailableWallpapers()
    expect(h.asked).toHaveLength(1)
    expect(quiet).toMatchObject({ checked: 0, changed: false, failed: false })

    vi.setSystemTime(Date.now() + 25 * HOUR)
    await checkUnavailableWallpapers()
    expect(h.asked).toHaveLength(2)
  })

  it('asks about a newly flagged id once more soon, and unflags it when Steam lists it again', async () => {
    h.gone = new Set(['2'])
    const { checkUnavailableWallpapers } = await boot()
    await checkUnavailableWallpapers()
    expect(stored()['2'].unavailable).toBe(true)

    h.gone = new Set()
    vi.setSystemTime(Date.now() + 6 * 60 * 1000)
    const second = await checkUnavailableWallpapers()
    expect(h.asked[1]).toEqual(['2'])
    expect(second.changed).toBe(true)
    expect(stored()['2'].unavailable).toBe(false)

    vi.setSystemTime(Date.now() + 6 * 60 * 1000)
    await checkUnavailableWallpapers()
    expect(h.asked).toHaveLength(2)
  })

  it('does not keep asking about an id Steam confirms as gone', async () => {
    h.gone = new Set(['2'])
    const { checkUnavailableWallpapers } = await boot()
    await checkUnavailableWallpapers()
    vi.setSystemTime(Date.now() + 6 * 60 * 1000)
    await checkUnavailableWallpapers()
    vi.setSystemTime(Date.now() + 6 * 60 * 1000)
    await checkUnavailableWallpapers()
    expect(h.asked).toEqual([['1', '2', '3'], ['2']])
  })

  it('checks a newly imported id on the next tick without the rest', async () => {
    const { checkUnavailableWallpapers } = await boot()
    await checkUnavailableWallpapers()
    stored()['4'] = { id: '4', title: '4', source: 'workshop', localPath: '/w/4' } as WallpaperMeta
    await checkUnavailableWallpapers()
    expect(h.asked[1]).toEqual(['4'])
  })

  it('takes at most 200 ids per background tick, the button takes all', async () => {
    h.data.wallpapers = workshopItems(450)
    const { checkUnavailableWallpapers } = await boot()
    await checkUnavailableWallpapers()
    await checkUnavailableWallpapers()
    await checkUnavailableWallpapers()
    expect(h.asked.map((ids) => ids.length)).toEqual([200, 200, 50])
    await checkUnavailableWallpapers()
    expect(h.asked).toHaveLength(3)

    const all = await checkUnavailableWallpapers(true)
    expect(all.checked).toBe(450)
  })

  it('waits before retrying after a failure, but the button still asks', async () => {
    h.steamFails = true
    const { checkUnavailableWallpapers } = await boot()
    expect((await checkUnavailableWallpapers()).failed).toBe(true)
    h.steamFails = false
    vi.setSystemTime(Date.now() + 3 * 60 * 1000)
    expect((await checkUnavailableWallpapers()).failed).toBe(true)
    expect(h.asked).toHaveLength(0)

    expect((await checkUnavailableWallpapers(true)).failed).toBe(false)
    expect(h.asked).toHaveLength(1)
  })

  it('does not mark ids as checked when the request failed', async () => {
    h.steamFails = true
    const { checkUnavailableWallpapers } = await boot()
    await checkUnavailableWallpapers()
    expect(h.data.checkedAt).toEqual({})
  })
})

describe('duration pass', () => {
  beforeEach(() => {
    h.data.wallpapers = { a: { ...meta('a'), type: 'video' }, b: { ...meta('b'), type: 'video' }, c: { ...meta('c'), type: 'scene' } }
    h.filled.length = 0
    h.releaseFill = null
    h.stopped = null
  })

  it('probes only what the filter shows', async () => {
    const { getAllWallpapers, probeMissingDurations } = await boot()
    probeMissingDurations(getAllWallpapers({ sortBy: 'duration', type: 'video', searchText: 'a' }))
    expect(h.filled).toEqual([['a']])
    h.releaseFill?.()
  })

  it('runs the latest list after the running pass instead of dropping it', async () => {
    const { getAllWallpapers, probeMissingDurations } = await boot()
    for (const searchText of ['a', 'b', 'c']) probeMissingDurations(getAllWallpapers({ sortBy: 'duration', searchText }))
    expect(h.filled).toEqual([['a']])
    expect(h.stopped?.()).toBe(true)
    h.releaseFill?.()
    await vi.waitFor(() => expect(h.filled).toEqual([['a'], ['c']]))
    expect(h.stopped?.()).toBe(false)
    h.releaseFill?.()
  })

  it('tells the window about new lengths at most every two seconds, across passes', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    try {
      const { getAllWallpapers, probeMissingDurations } = await boot()
      const changed = h.send
      changed.mockClear()
      probeMissingDurations(getAllWallpapers({ sortBy: 'duration' }))
      h.learned?.()
      expect(changed).toHaveBeenCalledTimes(1)

      probeMissingDurations(getAllWallpapers({ sortBy: 'duration' }))
      h.releaseFill?.()
      await vi.advanceTimersByTimeAsync(0)
      h.learned?.()
      h.learned?.()
      expect(changed).toHaveBeenCalledTimes(1)

      await vi.advanceTimersByTimeAsync(2000)
      expect(changed).toHaveBeenCalledTimes(2)
      h.releaseFill?.()
    } finally {
      vi.useRealTimers()
    }
  })

  it('drops the cached numbers of a replaced video and probes the new file even without an entry', async () => {
    const { refreshVideoProbe } = await boot()
    h.forgotten.length = 0
    h.revalidated.length = 0
    refreshVideoProbe('a')
    expect(h.forgotten).toEqual(['a'])
    expect(h.revalidated).toEqual([{ id: 'a', onlyKnown: false }])
  })

  it('does not start probing just because a list was asked for', async () => {
    const { getAllWallpapers } = await boot()
    getAllWallpapers({ sortBy: 'duration' })
    expect(h.filled).toEqual([])
  })
})

describe('nested folders', () => {
  beforeEach(() => {
    h.data.folders = []
  })

  it('creates a folder inside another and ignores an unknown parent', async () => {
    const lib = await boot()
    const top = lib.createFolder('Anime')
    const inner = lib.createFolder('Dark', top.id)
    const stray = lib.createFolder('Stray', 'missing')

    expect(top.parentId).toBeUndefined()
    expect(inner.parentId).toBe(top.id)
    expect(stray.parentId).toBeUndefined()
  })

  it('moves subfolders up when their folder is deleted', async () => {
    const lib = await boot()
    const a = lib.createFolder('A')
    const b = lib.createFolder('B', a.id)
    const c = lib.createFolder('C', b.id)

    lib.deleteFolder(b.id)
    expect(lib.getAllFolders().find((f) => f.id === c.id)?.parentId).toBe(a.id)

    lib.deleteFolder(a.id)
    const left = lib.getAllFolders()
    expect(left).toHaveLength(1)
    expect(left[0].parentId).toBeUndefined()
  })
})
