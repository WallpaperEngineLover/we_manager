import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  disk: {} as Record<string, unknown>,
  skipResume: false,
  engineUp: true,
  engineInstalled: true,
  targets: ['DP-1', 'DP-2'],
  assignments: {} as Record<string, string>,
  gate: null as Promise<string> | null,
  overtaken: false,
  crashed: new Set<string>(),
  missing: new Set<string>(),
  autostart: null as string | null,
  volumes: [] as unknown[],
  recover: (_screen: string, _wallpaperId: string): boolean => false,
  videos: {} as Record<string, number>,
  speed: undefined as number | undefined,
  played: null as ((screen: string) => number) | null,
  release: (_value: string) => {},
  dark: false,
  refresh: async (): Promise<void> => {},
  playlist: {
    id: 'p',
    title: 'p',
    items: [{ wallpaperId: 'a' }, { wallpaperId: 'b', volume: 30 }, { wallpaperId: 'c' }],
    settings: { randomize: false, sortBy: 'manual', defaultDurationSec: 60, defaultVolume: 80 },
    createdAt: 0,
    updatedAt: 0
  }
}))

vi.mock('electron', () => ({ app: { on: () => {} }, nativeTheme: { shouldUseDarkColors: false } }))
// the saved players outlive a "restart", which is a fresh import of the service
vi.mock('electron-store', () => ({
  default: class {
    constructor(opts: { defaults: Record<string, unknown> }) {
      h.disk.data ??= structuredClone(opts.defaults)
    }
    get(key: string): unknown {
      return (h.disk.data as Record<string, unknown>)[key]
    }
    set(key: string, value: unknown): void {
      ;(h.disk.data as Record<string, unknown>)[key] = value
    }
  }
}))
vi.mock('./playlist.service', () => ({
  getPlaylist: (id: string) => (id === 'p' ? h.playlist : null),
  getAllPlaylists: () => [h.playlist]
}))
vi.mock('./library.service', () => ({
  getWallpaper: (id: string) =>
    id === 'ghost'
      ? null
      : {
          id,
          title: id,
          type: h.videos[id] ? 'video' : 'scene',
          playbackSpeed: h.speed,
          localPath: `/w/${id}`,
          compat: h.crashed.has(id) ? { freshLaunch: 'crash' } : undefined
        },
  countApplied: () => {}
}))
vi.mock('./lwe-binary', () => ({ getLweStatus: () => ({ installed: h.engineInstalled }) }))
vi.mock('./lwe-instances', () => ({ isLweRunning: () => h.engineUp, playedMs: (_path: string, screen: string) => h.played?.(screen) ?? null }))
vi.mock('./lwe-hotswap', () => ({
  prepareLweWallpaper: async () => false,
  hotswapLweSettings: async (options: unknown, target: unknown) => { h.volumes.push([options, target]) }
}))
vi.mock('../utils/projectJson', () => ({ wallpaperIsOnDisk: (dir: string) => !h.missing.has(dir.slice(3)) }))
vi.mock('./config.service', () => ({ getAutostartPlaylistId: () => h.autostart, getSkipPlaylistResume: () => h.skipResume }))
vi.mock('./steam.service', () => ({ getFavoriteItemIds: () => [] }))
vi.mock('./wallpaper-state.service', () => ({ getAssignments: () => h.assignments }))
vi.mock('../utils/platform', () => ({ desktopPrefersDark: () => h.dark, refreshDesktopTheme: () => h.refresh() }))
vi.mock('../utils/video', () => ({
  wallpaperVideoDuration: async (dir: string) => h.videos[dir.slice(3)]
}))

const showWallpaper = vi.fn<(wallpaper: { id: string }, screen: string) => Promise<string>>(async (wallpaper, screen) => {
  const path = h.gate ? await h.gate : ''
  if (!h.overtaken) h.assignments[screen] = wallpaper.id

  return path
})
vi.mock('./display.service', () => ({
  expandScreen: (screen?: string) => (screen && screen !== '*' ? h.targets.filter((name) => name === screen) : h.targets),
  getDisplayTargets: () => h.targets,
  setBusyWallpaperSource: () => {},
  registerDisplayCollaborators: ({ playlistRecovery }: { playlistRecovery: typeof h.recover }) => { h.recover = playlistRecovery },
  showWallpaper
}))

const win = { isDestroyed: () => false, webContents: { send: () => {} } } as never

async function boot() {
  vi.resetModules()
  const player = await import('./playlist-player.service')
  const { setMainWindow } = await import('../utils/notifyWindow')
  setMainWindow(win)
  return player
}

async function pausedOnB() {
  const first = await boot()
  first.startPlaylist('p', 'DP-1')
  await vi.advanceTimersByTimeAsync(0)
  await first.nextItem('DP-1')
  first.pausePlaylist('DP-1')
  showWallpaper.mockClear()
}

async function neverLaunched() {
  h.gate = new Promise<string>(() => {})
  const first = await boot()
  first.startPlaylist('p', 'DP-1')
  first.pausePlaylist('DP-1')
  h.gate = null
  showWallpaper.mockClear()
  const second = await boot()
  second.initPlaylistPlayer()
  return second
}

async function savedOnDp1() {
  const first = await boot()
  first.startPlaylist('p', 'DP-1')
  await vi.advanceTimersByTimeAsync(0)
  h.skipResume = true
  const second = await boot()
  second.initPlaylistPlayer()
  return second
}

beforeEach(() => {
  vi.useFakeTimers()
  h.disk = {}
  h.skipResume = false
  h.engineUp = true
  h.engineInstalled = true
  h.targets = ['DP-1', 'DP-2']
  h.assignments = {}
  h.gate = null
  h.overtaken = false
  h.crashed.clear()
  h.missing.clear()
  h.autostart = null
  h.volumes = []
  h.videos = {}
  h.speed = undefined
  h.played = null
  h.playlist.items = [{ wallpaperId: 'a' }, { wallpaperId: 'b', volume: 30 }, { wallpaperId: 'c' }]
  showWallpaper.mockClear()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('after a restart', () => {
  it('a playing playlist resumes and keeps its screen away from wallpaper restore', async () => {
    const first = await boot()
    first.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    showWallpaper.mockClear()

    const second = await boot()
    second.initPlaylistPlayer()
    await vi.advanceTimersByTimeAsync(0)

    expect(showWallpaper).toHaveBeenCalledTimes(1)
    expect(second.playlistRestoreSkipScreens()).toEqual(['DP-1'])
  })

  it('a paused playlist shows nothing itself and hands restore the volume of the item it left', async () => {
    await pausedOnB()
    h.assignments = { 'DP-1': 'b' }

    const second = await boot()
    second.initPlaylistPlayer()
    await vi.advanceTimersByTimeAsync(0)

    expect(showWallpaper).not.toHaveBeenCalled()
    expect(second.getPlaybackStates()).toMatchObject([{ screen: 'DP-1', isPlaying: false, currentItemId: 'b', currentIndex: 1 }])
    expect(second.playlistRestoreSkipScreens()).toEqual([])
    expect(second.restoreVolume('DP-1', 'b')).toBe(30)
    expect(second.restoreVolume('DP-1', 'a')).toBeUndefined()
  })

  it('a wallpaper put on the screen by hand keeps its own volume, even when it is a playlist item', async () => {
    await pausedOnB()
    h.assignments = { 'DP-1': 'c' }

    const second = await boot()
    second.initPlaylistPlayer()

    expect(second.getPlaybackStates()).toMatchObject([{ currentItemId: null, currentIndex: 1 }])
    expect(second.restoreVolume('DP-1', 'c')).toBeUndefined()
  })

  it('an item put on the screen by hand keeps its own volume too when the playlist was already showing it', async () => {
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    h.assignments = { 'DP-1': 'a' }
    expect(service.restoreVolume('DP-1', 'a')).toBe(80)

    service.releasePlaylistScreen('DP-1')
    expect(service.restoreVolume('DP-1', 'a')).toBeUndefined()
  })

  it('keeps where the playlist was when Next moved it while it was paused', async () => {
    await pausedOnB()
    h.assignments = { 'DP-1': 'b' }
    const second = await boot()
    second.initPlaylistPlayer()
    await second.nextItem('DP-1')
    h.assignments = { 'DP-1': 'c' }

    const third = await boot()
    third.initPlaylistPlayer()

    expect(third.getPlaybackStates()).toMatchObject([{ currentItemId: 'c', currentIndex: 2 }])
    expect(third.restoreVolume('DP-1', 'c')).toBe(80)
  })

  it('keeps where the playlist was through a start where another wallpaper was on the screen', async () => {
    await pausedOnB()
    h.assignments = { 'DP-1': 'z' }
    const second = await boot()
    second.initPlaylistPlayer()
    h.assignments = { 'DP-1': 'b' }

    const third = await boot()
    third.initPlaylistPlayer()

    expect(third.getPlaybackStates()).toMatchObject([{ currentItemId: 'b', currentIndex: 1 }])
    expect(third.restoreVolume('DP-1', 'b')).toBe(30)
  })

  it('Resume shows the playlist item again after a wallpaper by hand, as it does after a restart', async () => {
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    showWallpaper.mockClear()

    service.releasePlaylistScreen('DP-1')
    h.assignments['DP-1'] = 'z'
    service.resumePlaylist('DP-1')
    await vi.advanceTimersByTimeAsync(0)

    expect(showWallpaper.mock.calls.map(([wallpaper]) => wallpaper.id)).toEqual(['a'])
  })

  it('Resume only starts the timer when the wallpaper by hand failed to launch', async () => {
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    showWallpaper.mockClear()

    service.releasePlaylistScreen('DP-1')
    service.resumePlaylist('DP-1')
    await vi.advanceTimersByTimeAsync(0)

    expect(showWallpaper).not.toHaveBeenCalled()
  })

  it('Resume sends the volume of the item when the same wallpaper was put there by hand', async () => {
    h.playlist.items = [{ wallpaperId: 'b', volume: 30 }, { wallpaperId: 'c' }]
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    service.pausePlaylist('DP-1')
    service.resumePlaylist('DP-1')
    expect(h.volumes).toEqual([])

    service.releasePlaylistScreen('DP-1')
    service.resumePlaylist('DP-1')
    expect(h.volumes).toEqual([[{ volume: 30 }, { screens: ['DP-1'] }]])
  })

  it('does not count a launch that something newer overtook as shown', async () => {
    h.overtaken = true
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)

    expect(service.getPlaybackStates()).toMatchObject([{ currentItemId: null }])
    expect((h.disk.data as { players: Record<string, { shownId: unknown }> }).players['DP-1'].shownId).toBeNull()
  })

  it('Resume shows the item again when the engine was killed while paused', async () => {
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    showWallpaper.mockClear()

    service.pausePlaylist('DP-1')
    h.engineUp = false
    service.resumePlaylist('DP-1')
    await vi.advanceTimersByTimeAsync(0)

    expect(showWallpaper.mock.calls.map(([wallpaper]) => wallpaper.id)).toEqual(['a'])
  })

  it('Resume does not show the item again when there is no engine to lose', async () => {
    h.engineInstalled = false
    h.engineUp = false
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    showWallpaper.mockClear()

    service.pausePlaylist('DP-1')
    service.resumePlaylist('DP-1')
    await vi.advanceTimersByTimeAsync(0)

    expect(showWallpaper).not.toHaveBeenCalled()
  })

  it('a second Resume does not start a second apply', async () => {
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    service.releasePlaylistScreen('DP-1')
    h.assignments['DP-1'] = 'z'
    showWallpaper.mockClear()
    h.gate = new Promise<string>(() => {})

    service.resumePlaylist('DP-1')
    service.resumePlaylist('DP-1')
    await vi.advanceTimersByTimeAsync(0)

    expect(showWallpaper).toHaveBeenCalledTimes(1)
  })

  it('Resume only starts the timer while the playlist item is still on the screen', async () => {
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    service.pausePlaylist('DP-1')
    showWallpaper.mockClear()

    service.resumePlaylist('DP-1')
    await vi.advanceTimersByTimeAsync(0)

    expect(showWallpaper).not.toHaveBeenCalled()
  })

  it('finds the assigned wallpaper of the shared screen', async () => {
    h.targets = ['*']
    const first = await boot()
    first.startPlaylist('p')
    await vi.advanceTimersByTimeAsync(0)
    await first.nextItem()
    first.pausePlaylist()
    h.assignments = { '*': 'b' }

    const second = await boot()
    second.initPlaylistPlayer()

    expect(second.getPlaybackStates()).toMatchObject([{ screen: '*', currentItemId: 'b' }])
    expect(second.restoreVolume('DP-1', 'b')).toBe(30)
  })

  describe('and nothing was shown by the playlist', () => {
    it('Resume shows the first item before the timer moves on', async () => {
      const second = await neverLaunched()

      second.resumePlaylist('DP-1')
      await vi.advanceTimersByTimeAsync(0)

      expect(showWallpaper.mock.calls.map(([wallpaper]) => wallpaper.id)).toEqual(['a'])
      expect(second.getPlaybackStates()).toMatchObject([{ isPlaying: true, currentItemId: 'a' }])

      await vi.advanceTimersByTimeAsync(61_000)
      expect(showWallpaper.mock.calls.map(([wallpaper]) => wallpaper.id)).toEqual(['a', 'b'])
    })

    it('Next shows the first item, not the second', async () => {
      const second = await neverLaunched()

      await second.nextItem('DP-1')

      expect(showWallpaper.mock.calls.map(([wallpaper]) => wallpaper.id)).toEqual(['a'])
    })

    it('Next goes on from the item it showed last, also when a wallpaper by hand is on the screen', async () => {
      await pausedOnB()
      h.assignments = { 'DP-1': 'z' }
      const second = await boot()
      second.initPlaylistPlayer()

      await second.nextItem('DP-1')

      expect(showWallpaper.mock.calls.map(([wallpaper]) => wallpaper.id)).toEqual(['c'])
    })

    it('Previous shows the item the playlist is on', async () => {
      const second = await neverLaunched()

      await second.previousItem('DP-1')

      expect(showWallpaper.mock.calls.map(([wallpaper]) => wallpaper.id)).toEqual(['a'])
    })
  })
})

describe('playlists that are not resumed', () => {
  it('make no player but keep the playing saved screen out of wallpaper restore', async () => {
    const second = await savedOnDp1()

    expect(second.getPlaybackStates()).toEqual([])
    expect(second.playlistRestoreSkipScreens()).toEqual(['DP-1'])
  })

  it('also keep a paused one away from wallpaper restore', async () => {
    const first = await boot()
    first.startPlaylist('p', 'DP-1')
    first.pausePlaylist('DP-1')
    h.skipResume = true

    const second = await boot()
    second.initPlaylistPlayer()

    expect(second.playlistRestoreSkipScreens()).toEqual(['DP-1'])
  })

  it('keep the saved player for a later start with the setting off', async () => {
    await savedOnDp1()
    h.skipResume = false
    showWallpaper.mockClear()

    const third = await boot()
    third.initPlaylistPlayer()
    await vi.advanceTimersByTimeAsync(0)

    expect(showWallpaper).toHaveBeenCalledTimes(1)
  })

  it('keep it through a playlist started on another screen, also after the setting is turned off', async () => {
    const second = await savedOnDp1()
    h.skipResume = false

    second.startPlaylist('p', 'DP-2')
    await vi.advanceTimersByTimeAsync(0)
    showWallpaper.mockClear()

    const third = await boot()
    third.initPlaylistPlayer()
    await vi.advanceTimersByTimeAsync(0)

    expect(showWallpaper.mock.calls.map(([, screen]) => screen).sort()).toEqual(['DP-1', 'DP-2'])
  })

  it('are not forgotten by a pause of all of them', async () => {
    const first = await boot()
    first.startPlaylist('p')
    await vi.advanceTimersByTimeAsync(0)
    h.skipResume = true
    const second = await boot()
    second.initPlaylistPlayer()
    second.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)

    second.pausePlaylist()

    expect(second.playlistRestoreSkipScreens().sort()).toEqual(['DP-1', 'DP-2'])
  })

  it('give the screen back when a wallpaper is put on it by hand', async () => {
    const second = await savedOnDp1()

    second.releasePlaylistScreen('DP-1')

    expect(second.playlistRestoreSkipScreens()).toEqual([])
  })

  it('give the screen back when a wallpaper is put on it by hand while its playlist plays', async () => {
    const first = await boot()
    first.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    h.skipResume = true
    const second = await boot()
    second.initPlaylistPlayer()
    second.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    expect(second.playlistRestoreSkipScreens()).toEqual(['DP-1'])

    second.releasePlaylistScreen('DP-1')
    h.assignments['DP-1'] = 'z'

    expect(second.playlistRestoreSkipScreens()).toEqual([])
  })

  it('give the screen back when its playlist is stopped', async () => {
    const second = await savedOnDp1()

    second.stopPlaylist('DP-1')

    expect(second.playlistRestoreSkipScreens()).toEqual([])
  })

  it('ignore a shared screen entry in per-screen mode and a playlist without items', async () => {
    const first = await boot()
    first.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    ;(h.disk.data as { players: Record<string, unknown> }).players['*'] = { playlistId: 'p', isPlaying: true }
    h.skipResume = true

    const second = await boot()
    second.initPlaylistPlayer()
    expect(second.playlistRestoreSkipScreens()).toEqual(['DP-1'])

    h.playlist.items = []
    expect(second.playlistRestoreSkipScreens()).toEqual([])
  })

  it('ignore a saved screen whose playlist is gone', async () => {
    const first = await boot()
    first.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    ;(h.disk.data as { players: Record<string, { playlistId: string }> }).players['DP-1'].playlistId = 'gone'
    h.skipResume = true

    const second = await boot()
    second.initPlaylistPlayer()

    expect(second.playlistRestoreSkipScreens()).toEqual([])
  })
})

describe('a monitor that is not up yet', () => {
  it('keeps its saved playlist for the start where it is', async () => {
    const first = await boot()
    first.startPlaylist('p')
    await vi.advanceTimersByTimeAsync(0)
    h.targets = ['DP-2']

    const second = await boot()
    second.initPlaylistPlayer()
    await vi.advanceTimersByTimeAsync(0)
    h.targets = ['DP-1', 'DP-2']
    showWallpaper.mockClear()

    const third = await boot()
    third.initPlaylistPlayer()
    await vi.advanceTimersByTimeAsync(0)

    expect(showWallpaper.mock.calls.map(([, screen]) => screen).sort()).toEqual(['DP-1', 'DP-2'])
  })
})

describe('what is saved', () => {
  it('drops the players of playlists that no longer exist', async () => {
    const first = await boot()
    first.startPlaylist('p', 'DP-1')
    first.startPlaylist('p', 'DP-2')
    await vi.advanceTimersByTimeAsync(0)
    const players = (h.disk.data as { players: Record<string, { playlistId: string }> }).players
    players['DP-1'].playlistId = 'gone'

    const second = await boot()
    second.initPlaylistPlayer()

    expect(Object.keys((h.disk.data as { players: object }).players)).toEqual(['DP-2'])
  })
})

describe('an item played on a screen that was unplugged meanwhile', () => {
  it('is refused and leaves the other screens alone', async () => {
    const service = await boot()
    await expect(service.playItem('p', 'c', 'DP-9')).rejects.toThrow('DP-9 is not connected')
    expect(showWallpaper).not.toHaveBeenCalled()
    expect(service.getPlaybackStates().some((state) => state.playlistId === 'p')).toBe(false)
  })
})

describe('holding a playlist for a while', () => {
  it('is not held any more after a play of one of its items', async () => {
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    const resume = service.suspendPlaylist('DP-1')

    await service.playItem('p', 'c', 'DP-1')
    showWallpaper.mockClear()
    resume()
    await vi.advanceTimersByTimeAsync(0)

    expect(showWallpaper).not.toHaveBeenCalled()
  })

  it('saves a held playlist as playing when something else persists', async () => {
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    service.startPlaylist('p', 'DP-2')
    await vi.advanceTimersByTimeAsync(0)

    service.suspendPlaylist('DP-1')
    service.pausePlaylist('DP-2')

    const saved = (h.disk.data as { players: Record<string, { isPlaying: boolean }> }).players
    expect(saved['DP-1'].isPlaying).toBe(true)
  })

  it('lets it go on afterwards without having saved a pause', async () => {
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)

    const resume = service.suspendPlaylist('DP-1')

    expect(service.getPlaybackStates()[0].isPlaying).toBe(false)
    expect((h.disk.data as { players: Record<string, { isPlaying: boolean }> }).players['DP-1'].isPlaying).toBe(true)

    resume()
    expect(service.getPlaybackStates()[0].isPlaying).toBe(true)
  })

  it('leaves it alone when somebody paused it meanwhile', async () => {
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)

    const resume = service.suspendPlaylist('DP-1')
    service.pausePlaylist('DP-1')
    resume()

    expect(service.getPlaybackStates()[0].isPlaying).toBe(false)
  })
})

describe('an apply that something took the player from', () => {
  it('does not go on to the next items when its launch fails after a restart', async () => {
    let fail: (reason: Error) => void = () => {}
    showWallpaper.mockImplementationOnce(() => new Promise<string>((_resolve, reject) => { fail = reject }))
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    showWallpaper.mockClear()

    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    fail(new Error('declined'))
    await vi.advanceTimersByTimeAsync(0)

    expect(showWallpaper.mock.calls.map(([wallpaper]) => wallpaper.id)).toEqual(['a'])
  })

  it('does not go on after a stop either', async () => {
    let fail: (reason: Error) => void = () => {}
    showWallpaper.mockImplementationOnce(() => new Promise<string>((_resolve, reject) => { fail = reject }))
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    showWallpaper.mockClear()

    service.stopPlaylist('DP-1')
    fail(new Error('declined'))
    await vi.advanceTimersByTimeAsync(0)

    expect(showWallpaper).not.toHaveBeenCalled()
  })
})

describe('stopping during an apply', () => {
  it('does not arm the timer of the player that is gone', async () => {
    h.gate = new Promise<string>((resolve) => {
      h.release = resolve
    })
    const service = await boot()

    service.startPlaylist('p', 'DP-1')
    service.stopPlaylist('DP-1')
    h.release('')
    await vi.advanceTimersByTimeAsync(3_600_000)

    expect(showWallpaper).toHaveBeenCalledTimes(1)
  })
})

describe('items that crash', () => {
  it('are still tried when the only other item is gone from the library', async () => {
    h.playlist.items = [{ wallpaperId: 'a' }, { wallpaperId: 'ghost' }]
    h.crashed.add('a')
    const service = await boot()

    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)

    expect(h.assignments['DP-1']).toBe('a')
  })
})

describe('items on a drive that is not mounted', () => {
  const shown = () => showWallpaper.mock.calls.map(([wallpaper]) => wallpaper.id)

  it('are never launched, whatever else is left plays', async () => {
    h.missing = new Set(['a', 'c'])
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(3 * 61_000)
    expect(shown()).toEqual(['b'])

    h.missing.clear()
    await vi.advanceTimersByTimeAsync(2 * 61_000)
    expect(shown()).toContain('c')
  })

  it('are looked at again soon when nothing else is there', async () => {
    h.playlist.settings.defaultDurationSec = 86_400
    h.missing = new Set(['a', 'b', 'c'])
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(90_000)
    expect(showWallpaper).not.toHaveBeenCalled()

    h.missing.clear()
    await vi.advanceTimersByTimeAsync(60_000)
    h.playlist.settings.defaultDurationSec = 60
    expect(shown()).toEqual(['a'])
  })

  it('do not keep the crashing ones out when those are all there is', async () => {
    h.missing = new Set(['a', 'c'])
    h.crashed.add('b')
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    expect(shown()).toEqual(['b'])
  })
})

describe('a crash on a playing screen', () => {
  async function playing() {
    const service = await boot()
    service.initPlaylistPlayer()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    showWallpaper.mockClear()
    return service
  }

  it('goes on with the next item', async () => {
    await playing()
    h.crashed.add('a')
    expect(h.recover('DP-1', 'a')).toBe(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(showWallpaper.mock.calls.map(([wallpaper]) => wallpaper.id)).toEqual(['b'])
  })

  it('does not launch the only item, or one crashing item after another, again at once', async () => {
    h.playlist.items = [{ wallpaperId: 'a' }]
    await playing()
    expect(h.recover('DP-1', 'a')).toBe(false)

    h.playlist.items = [{ wallpaperId: 'a' }, { wallpaperId: 'b' }]
    h.crashed.add('b')
    await playing()
    expect(h.recover('DP-1', 'a')).toBe(false)
    expect(showWallpaper).not.toHaveBeenCalled()
  })
})

describe('an engine that cannot start', () => {
  it('is tried again after a while, not with every item in turn', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const service = await boot()
    const { EngineStartError } = await import('./lwe-errors')
    showWallpaper.mockClear()
    showWallpaper.mockRejectedValueOnce(new EngineStartError('no libfoo.so'))
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    expect(showWallpaper).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(59_000)
    expect(showWallpaper).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2000)
    expect(showWallpaper.mock.calls.map(([wallpaper]) => wallpaper.id)).toEqual(['a', 'a'])
    expect(service.getPlaybackState().currentItemId).toBe('a')
  })
})

describe('the previous item', () => {
  it('is the one before those that would be skipped', async () => {
    h.playlist.items = [{ wallpaperId: 'a' }, { wallpaperId: 'b' }, { wallpaperId: 'ghost' }, { wallpaperId: 'c' }]
    const service = await boot()
    await service.playItem('p', 'c', 'DP-1')
    h.crashed.add('b')
    showWallpaper.mockClear()

    await service.previousItem('DP-1')
    expect(showWallpaper.mock.calls.map(([wallpaper]) => wallpaper.id)).toEqual(['a'])
  })
})

describe('an item taken out of the playlist while it plays', () => {
  it('does not come up in the rest of the round', async () => {
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    h.playlist.items = [{ wallpaperId: 'a' }, { wallpaperId: 'c' }]
    service.playlistEdited('p')
    await vi.advanceTimersByTimeAsync(61_000)
    expect(showWallpaper.mock.calls.map(([wallpaper]) => wallpaper.id)).toEqual(['a', 'c'])
  })

  it('starts the new round at once when none of the old one is left', async () => {
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    h.playlist.items = [{ wallpaperId: 'x' }, { wallpaperId: 'y' }]
    service.playlistEdited('p')
    await vi.advanceTimersByTimeAsync(61_000)
    expect(showWallpaper.mock.calls.map(([wallpaper]) => wallpaper.id)).toEqual(['a', 'x'])
  })
})

describe('a changed volume', () => {
  const { settings } = h.playlist
  const itemA = () => h.playlist.items[0] as { volume?: number }
  afterEach(() => {
    delete itemA().volume
    settings.defaultVolume = 80
  })

  it('goes to the screens that still show the item', async () => {
    const service = await boot()
    service.startPlaylist('p')
    await vi.advanceTimersByTimeAsync(0)
    h.assignments['DP-2'] = 'other'
    h.volumes = []
    itemA().volume = 20
    service.playlistVolumeEdited('p', 'a')
    expect(h.volumes).toEqual([[{ volume: 20 }, { screens: ['DP-1'] }]])
    service.playlistVolumeEdited('p', 'b')
    settings.defaultVolume = 50
    service.playlistVolumeEdited('p')
    expect(h.volumes).toHaveLength(1)
    delete itemA().volume
    service.playlistVolumeEdited('p')
    expect(h.volumes).toHaveLength(2)
    expect(h.volumes[1]).toEqual([{ volume: 50 }, { screens: ['DP-1'] }])
  })

  it('goes out again when the same value is picked: the engine can play at one set in the sidebar', async () => {
    const service = await boot()
    service.startPlaylist('p')
    await vi.advanceTimersByTimeAsync(0)
    h.volumes = []
    service.playlistVolumeEdited('p')
    expect(h.volumes).not.toHaveLength(0)
  })

  it('leaves a screen alone that was given to something else, also with the same wallpaper', async () => {
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    service.releasePlaylistScreen('DP-1')
    h.volumes = []
    itemA().volume = 20
    service.playlistVolumeEdited('p', 'a')
    expect(h.volumes).toEqual([])
  })
})

describe('a changed duration', () => {
  const settings = h.playlist.settings
  afterEach(() => { settings.defaultDurationSec = 60 })

  it('counts for the item that is up, but not while it is being typed', async () => {
    settings.defaultDurationSec = 86_400
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(3_600_000)
    settings.defaultDurationSec = 3
    service.playlistEdited('p')
    await vi.advanceTimersByTimeAsync(4000)
    settings.defaultDurationSec = 300
    service.playlistEdited('p')
    await vi.advanceTimersByTimeAsync(299_000)
    expect(showWallpaper).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2000)
    expect(showWallpaper).toHaveBeenCalledTimes(2)
  })

  it('leaves the timer alone when something else was edited', async () => {
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(50_000)
    service.playlistEdited('p')
    await vi.advanceTimersByTimeAsync(11_000)
    expect(showWallpaper).toHaveBeenCalledTimes(2)
  })
})

describe('going back to a playlist', () => {
  const settings = h.playlist.settings as Record<string, unknown>
  afterEach(() => { delete settings.mode })

  it('goes on from the item it was on', async () => {
    const service = await boot()
    expect(await service.returnToPlaylist('p', 'DP-1', 'b')).toBe(true)
    expect(service.getPlaybackStates()).toMatchObject([{ currentItemId: 'b', isPlaying: true }])
    await vi.advanceTimersByTimeAsync(61_000)
    expect(showWallpaper.mock.calls.map(([wallpaper]) => wallpaper.id)).toEqual(['b', 'c'])
  })

  it('leaves one that was paused paused on its item, with the volume of that', async () => {
    const service = await boot()
    await service.returnToPlaylist('p', 'DP-1', 'b', true)
    expect(showWallpaper.mock.calls[0]).toMatchObject([{ id: 'b' }, 'DP-1', { volume: 30 }])
    expect(service.getPlaybackStates()).toMatchObject([{ currentItemId: 'b', currentIndex: 1, isPlaying: false }])
    showWallpaper.mockClear()
    service.resumePlaylist('DP-1')
    await vi.advanceTimersByTimeAsync(61_000)
    expect(showWallpaper.mock.calls.map(([wallpaper]) => wallpaper.id)).toEqual(['c'])
  })

  it('has nowhere to go back to when the item is gone, and none that the clock would not show now', async () => {
    const service = await boot()
    expect(await service.returnToPlaylist('p', 'DP-1', 'taken out')).toBe(false)
    expect(await service.returnToPlaylist('gone', 'DP-1', 'a', true)).toBe(false)
    h.missing.add('a')
    expect(await service.returnToPlaylist('p', 'DP-1', 'a', true)).toBe(false)
    h.missing.clear()
    settings.mode = 'daytime'
    expect(await service.returnToPlaylist('p', 'DP-1', 'a')).toBe(false)
    expect(showWallpaper).not.toHaveBeenCalled()
  })
})

describe('a daytime playlist', () => {
  const settings = h.playlist.settings as Record<string, unknown>

  beforeEach(() => {
    settings.mode = 'daytime'
  })

  afterEach(() => {
    delete settings.mode
    showWallpaper.mockReset()
  })

  it('keeps a pick made while the first apply was still waiting', async () => {
    vi.setSystemTime(new Date(2026, 0, 5, 10, 0))
    h.gate = new Promise<string>((resolve) => {
      h.release = resolve
    })
    const service = await boot()

    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    h.gate = null
    void service.playItem('p', 'a', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    h.overtaken = true
    h.release('')
    await vi.advanceTimersByTimeAsync(0)
    showWallpaper.mockClear()

    await vi.advanceTimersByTimeAsync(120_000)

    expect(showWallpaper).not.toHaveBeenCalled()
  })

  it('tries only the clock item again after it failed, the stand-in stays on the screen', async () => {
    vi.setSystemTime(new Date(2026, 0, 5, 7, 0))
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)

    showWallpaper.mockImplementation(async (wallpaper, screen) => {
      if (wallpaper.id === 'b') throw new Error('declined')
      h.assignments[screen] = wallpaper.id
      return ''
    })
    showWallpaper.mockClear()
    vi.setSystemTime(new Date(2026, 0, 5, 10, 0))
    await vi.advanceTimersByTimeAsync(10_000)
    expect(showWallpaper.mock.calls.map(([wallpaper]) => wallpaper.id)).toEqual(['b', 'c'])

    showWallpaper.mockClear()
    await vi.advanceTimersByTimeAsync(300_000)

    const shown = showWallpaper.mock.calls.map(([wallpaper]) => wallpaper.id)
    expect(shown.length).toBeGreaterThan(0)
    expect(new Set(shown)).toEqual(new Set(['b']))
  })

  it('tries the clock item again when every item is flagged as crashing, as it was not skipped on purpose', async () => {
    vi.setSystemTime(new Date(2026, 0, 5, 7, 0))
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)

    for (const id of ['a', 'b', 'c']) h.crashed.add(id)
    showWallpaper.mockImplementation(async (wallpaper, screen) => {
      if (wallpaper.id === 'b') throw new Error('declined')
      h.assignments[screen] = wallpaper.id
      return ''
    })
    showWallpaper.mockClear()
    vi.setSystemTime(new Date(2026, 0, 5, 10, 0))
    await vi.advanceTimersByTimeAsync(10_000)
    expect(showWallpaper.mock.calls.map(([wallpaper]) => wallpaper.id)).toEqual(['b', 'c'])

    showWallpaper.mockClear()
    await vi.advanceTimersByTimeAsync(300_000)

    const shown = showWallpaper.mock.calls.map(([wallpaper]) => wallpaper.id)
    expect(shown.length).toBeGreaterThan(0)
    expect(new Set(shown)).toEqual(new Set(['b']))
  })

  it('goes on from the stand-in when the failed item is skipped on purpose later', async () => {
    vi.setSystemTime(new Date(2026, 0, 5, 7, 0))
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)

    showWallpaper.mockImplementation(async (wallpaper, screen) => {
      if (wallpaper.id === 'b') throw new Error('declined')
      h.assignments[screen] = wallpaper.id
      return ''
    })
    vi.setSystemTime(new Date(2026, 0, 5, 10, 0))
    await vi.advanceTimersByTimeAsync(10_000)
    h.crashed.add('b')
    await vi.advanceTimersByTimeAsync(70_000)
    showWallpaper.mockClear()
    const changed = vi.fn<() => void>()
    service.onPlaybackStateChanged(changed)

    await vi.advanceTimersByTimeAsync(600_000)

    expect(showWallpaper).not.toHaveBeenCalled()
    expect(changed).not.toHaveBeenCalled()
  })

  it('shows the stand-in again when the retry of the failed item took the screen with it', async () => {
    vi.setSystemTime(new Date(2026, 0, 5, 7, 0))
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)

    let triedB = 0
    showWallpaper.mockImplementation(async (wallpaper, screen) => {
      if (wallpaper.id === 'b') {
        if (++triedB > 1) {
          delete h.assignments[screen]
          h.crashed.add('b')
        }
        throw new Error('crashed')
      }
      h.assignments[screen] = wallpaper.id
      return ''
    })
    vi.setSystemTime(new Date(2026, 0, 5, 10, 0))
    await vi.advanceTimersByTimeAsync(300_000)

    expect(h.assignments['DP-1']).toBe('c')
  })

  it('leaves the position of a pick alone when the retry it overtook fails', async () => {
    vi.setSystemTime(new Date(2026, 0, 5, 7, 0))
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)

    let failRetry: ((reason: Error) => void) | undefined
    let triedB = 0
    showWallpaper.mockImplementation(async (wallpaper, screen) => {
      if (wallpaper.id === 'b') {
        if (++triedB === 1) throw new Error('declined')
        return await new Promise<string>((_resolve, reject) => { failRetry = reject })
      }
      h.assignments[screen] = wallpaper.id
      return ''
    })
    vi.setSystemTime(new Date(2026, 0, 5, 10, 0))
    await vi.advanceTimersByTimeAsync(70_000)
    expect(triedB).toBe(2)

    void service.playItem('p', 'a', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    failRetry?.(new Error('declined again'))
    await vi.advanceTimersByTimeAsync(0)

    expect(service.getPlaybackStates()[0].currentIndex).toBe(0)
  })

  it('remembers where the clock is when a pause came during the apply', async () => {
    vi.setSystemTime(new Date(2026, 0, 5, 7, 0))
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)

    let launched: (() => void) | undefined
    showWallpaper.mockImplementation(async (wallpaper, screen) => {
      await new Promise<void>((resolve) => { launched = resolve })
      h.assignments[screen] = wallpaper.id
      return ''
    })
    vi.setSystemTime(new Date(2026, 0, 5, 10, 0))
    await vi.advanceTimersByTimeAsync(10_000)
    service.pausePlaylist('DP-1')
    launched?.()
    await vi.advanceTimersByTimeAsync(0)
    showWallpaper.mockClear()

    service.resumePlaylist('DP-1')
    await vi.advanceTimersByTimeAsync(30_000)

    expect(showWallpaper).not.toHaveBeenCalled()
  })

  it('tries the item that did not launch at the start again', async () => {
    vi.setSystemTime(new Date(2026, 0, 5, 10, 0))
    let triedB = 0
    showWallpaper.mockImplementation(async (wallpaper, screen) => {
      if (wallpaper.id === 'b' && ++triedB < 3) throw new Error('drive not mounted')
      h.assignments[screen] = wallpaper.id
      return ''
    })
    const service = await boot()

    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    expect(h.assignments['DP-1']).toBe('c')

    await vi.advanceTimersByTimeAsync(70_000)
    expect(triedB).toBe(2)

    await vi.advanceTimersByTimeAsync(70_000)
    expect(h.assignments['DP-1']).toBe('b')
  })

  it('goes over to the item of the clock once its drive is mounted', async () => {
    vi.setSystemTime(new Date(2026, 0, 5, 10, 0))
    h.missing.add('b')
    showWallpaper.mockImplementation(async (wallpaper, screen) => (h.assignments[screen] = wallpaper.id))
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(200_000)
    expect(showWallpaper.mock.calls.map(([wallpaper]) => wallpaper.id)).toEqual(['c'])

    h.missing.clear()
    await vi.advanceTimersByTimeAsync(70_000)
    expect(h.assignments['DP-1']).toBe('b')
  })

  it('goes on trying the item that did not launch after a pause and resume', async () => {
    vi.setSystemTime(new Date(2026, 0, 5, 10, 0))
    let triedB = 0
    showWallpaper.mockImplementation(async (wallpaper, screen) => {
      if (wallpaper.id === 'b' && ++triedB < 3) throw new Error('drive not mounted')
      h.assignments[screen] = wallpaper.id
      return ''
    })
    const service = await boot()

    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    service.pausePlaylist('DP-1')
    service.resumePlaylist('DP-1')

    await vi.advanceTimersByTimeAsync(70_000)
    expect(triedB).toBe(2)

    await vi.advanceTimersByTimeAsync(70_000)
    expect(h.assignments['DP-1']).toBe('b')
  })

  it('tells the window when a pause came during the apply', async () => {
    vi.setSystemTime(new Date(2026, 0, 5, 7, 0))
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)

    let launched: (() => void) | undefined
    showWallpaper.mockImplementation(async (wallpaper, screen) => {
      await new Promise<void>((resolve) => { launched = resolve })
      h.assignments[screen] = wallpaper.id
      return ''
    })
    vi.setSystemTime(new Date(2026, 0, 5, 10, 0))
    await vi.advanceTimersByTimeAsync(10_000)
    service.pausePlaylist('DP-1')
    const changed = vi.fn<() => void>()
    service.onPlaybackStateChanged(changed)
    launched?.()
    await vi.advanceTimersByTimeAsync(0)

    expect(service.getPlaybackStates()[0].currentItemId).toBe('b')
    expect(changed).toHaveBeenCalled()
  })

  it('retries a wallpaper in the slot of the clock when it is in two slots', async () => {
    h.playlist.items = [{ wallpaperId: 'a' }, { wallpaperId: 'b' }, { wallpaperId: 'a' }]
    vi.setSystemTime(new Date(2026, 0, 5, 7, 0))
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)

    let triedA = 0
    showWallpaper.mockImplementation(async (wallpaper, screen) => {
      if (wallpaper.id === 'a' && ++triedA <= 2) throw new Error('drive not mounted')
      h.assignments[screen] = wallpaper.id
      return ''
    })
    vi.setSystemTime(new Date(2026, 0, 5, 20, 0))
    await vi.advanceTimersByTimeAsync(10_000)
    expect(h.assignments['DP-1']).toBe('b')

    await vi.advanceTimersByTimeAsync(70_000)

    expect(h.assignments['DP-1']).toBe('a')
    expect(service.getPlaybackStates()[0].currentIndex).toBe(2)
  })

  it('saves what the clock put on the screen', async () => {
    vi.setSystemTime(new Date(2026, 0, 5, 7, 0))
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)

    vi.setSystemTime(new Date(2026, 0, 5, 10, 0))
    await vi.advanceTimersByTimeAsync(10_000)

    const saved = (h.disk.data as { players: Record<string, { shownId: string }> }).players
    expect(saved['DP-1'].shownId).toBe('b')
  })
})

describe('playing an item without naming a screen', () => {
  it('leaves a screen with a wallpaper put there by hand', async () => {
    const service = await boot()
    service.startPlaylist('p')
    await vi.advanceTimersByTimeAsync(0)
    service.releasePlaylistScreen('DP-2')
    h.assignments['DP-2'] = 'z'
    showWallpaper.mockClear()

    await service.playItem('p', 'c')
    expect(showWallpaper.mock.calls.map(([, screen]) => screen)).toEqual(['DP-1'])

    service.releasePlaylistScreen('DP-1')
    showWallpaper.mockClear()
    await service.playItem('p', 'b')
    expect(showWallpaper.mock.calls.map(([, screen]) => screen)).toEqual(['DP-1', 'DP-2'])
  })
})

describe('what a LAN client mirrors', () => {
  it('is a screen the playlist still has, not one that got another wallpaper by hand', async () => {
    const service = await boot()
    service.startPlaylist('p')
    await vi.advanceTimersByTimeAsync(0)
    service.releasePlaylistScreen('DP-1')
    const { getShowingStates } = await import('./playlist-player-state')
    expect(getShowingStates().map((s) => [s.screen, s.isPlaying])).toEqual([['DP-2', true], ['DP-1', false]])
  })
})

describe('the start of the app', () => {
  it('counts a playlist as resumed only when one plays again', async () => {
    const first = await boot()
    first.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    const second = await boot()
    expect(second.initPlaylistPlayer()).toBe(true)
    await vi.advanceTimersByTimeAsync(0)

    second.releasePlaylistScreen('DP-1')
    expect((await boot()).initPlaylistPlayer()).toBe(false)
    h.autostart = 'p'
    expect((await boot()).initPlaylistPlayer()).toBe(true)
  })
})

describe('toggling playback', () => {
  it('pauses what plays and resumes otherwise', async () => {
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)

    expect(service.togglePlayback()).toMatchObject([{ isPlaying: false }])
    expect(service.togglePlayback()).toMatchObject([{ isPlaying: true }])
  })

  it('leaves a screen with a wallpaper put there by hand', async () => {
    const service = await boot()
    service.startPlaylist('p')
    await vi.advanceTimersByTimeAsync(0)
    service.releasePlaylistScreen('DP-2')
    h.assignments['DP-2'] = 'z'
    showWallpaper.mockClear()

    service.togglePlayback()
    service.togglePlayback()
    await vi.advanceTimersByTimeAsync(0)

    expect(service.getPlaybackStates().map((s) => [s.screen, s.isPlaying])).toEqual([['DP-1', true], ['DP-2', false]])
    expect(showWallpaper).not.toHaveBeenCalled()

    service.pausePlaylist()
    service.resumePlaylist()
    await vi.advanceTimersByTimeAsync(0)
    expect(service.getPlaybackStates().map((s) => [s.screen, s.isPlaying])).toEqual([['DP-1', true], ['DP-2', false]])
    expect(showWallpaper).not.toHaveBeenCalled()
  })

  it('leaves it to that wallpaper too when the playlist is asked for by its key', async () => {
    const service = await boot()
    service.startPlaylist('p')
    await vi.advanceTimersByTimeAsync(0)
    service.releasePlaylistScreen('DP-2')
    h.assignments['DP-2'] = 'z'
    showWallpaper.mockClear()

    expect(service.continuePlaylist('p')).toBe(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(service.getPlaybackStates().map((s) => [s.screen, s.isPlaying])).toEqual([['DP-1', true], ['DP-2', false]])
    expect(showWallpaper).not.toHaveBeenCalled()

    service.pausePlaylist('DP-1')
    expect(service.continuePlaylist('p')).toBe(true)
    expect(service.getPlaybackStates().map((s) => [s.screen, s.isPlaying])).toEqual([['DP-1', true], ['DP-2', false]])

    service.stopPlaylist()
    expect(service.continuePlaylist('p')).toBe(false)
  })

  it('resumes a playlist that is paused on one of its screens', async () => {
    const service = await boot()
    service.startPlaylist('p')
    await vi.advanceTimersByTimeAsync(0)
    service.pausePlaylist('DP-2')
    expect(service.continuePlaylist('p')).toBe(true)
    expect(service.getPlaybackStates().every((s) => s.isPlaying)).toBe(true)
  })

  it('takes such a screen back when nothing else is there to resume', async () => {
    const service = await boot()
    service.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    service.releasePlaylistScreen('DP-1')

    expect(service.togglePlayback()).toMatchObject([{ isPlaying: true }])
  })

  it('remembers over a restart that the screen was given away', async () => {
    const first = await boot()
    first.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    first.releasePlaylistScreen('DP-1')

    const second = await boot()
    second.initPlaylistPlayer()
    const { players } = await import('./playlist-player-state')

    expect(players.get('DP-1')?.hold).toBe('released')
  })
})

describe('the next item', () => {
  it('is never the one that is up already when a shuffled round starts', async () => {
    h.playlist.settings.randomize = true
    h.playlist.items = [{ wallpaperId: 'a' }, { wallpaperId: 'b' }]
    try {
      const player = await boot()
      player.startPlaylist('p', 'DP-1')
      await vi.advanceTimersByTimeAsync(20 * 60_500)
      const shown = showWallpaper.mock.calls.map(([wallpaper]) => wallpaper.id)
      expect(shown.length).toBeGreaterThan(15)
      expect(shown.some((id, i) => id === shown[i - 1])).toBe(false)
    } finally {
      h.playlist.settings.randomize = false
    }
  })

  it('is known at the end of a shuffled round, and the new round starts with it', async () => {
    h.playlist.settings.randomize = true
    try {
      const player = await boot()
      const { onUpcomingItem } = await import('./playlist-player-state')
      const announced: string[] = []
      onUpcomingItem(({ itemId }) => { announced.push(itemId) })
      player.startPlaylist('p', 'DP-1')
      await vi.advanceTimersByTimeAsync(0)
      await player.nextItem('DP-1')
      await player.nextItem('DP-1')
      const predicted = announced.at(-1)
      expect(predicted).toBeDefined()

      showWallpaper.mockClear()
      await player.nextItem('DP-1')
      expect(showWallpaper.mock.calls[0]?.[0].id).toBe(predicted)
    } finally {
      h.playlist.settings.randomize = false
    }
  })
})

describe('an item with no time of its own to show', () => {
  it('stays for a second at least', async () => {
    h.playlist.items = [{ wallpaperId: 'a', durationSec: 0 }, { wallpaperId: 'b', durationSec: -5 }, { wallpaperId: 'c' }] as never
    const player = await boot()
    player.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(900)
    expect(showWallpaper.mock.calls.map(([wallpaper]) => wallpaper.id)).toEqual(['a'])
    await vi.advanceTimersByTimeAsync(1000)
    expect(showWallpaper.mock.calls.map(([wallpaper]) => wallpaper.id)).toEqual(['a', 'b'])
  })
})

describe('a playlist of one item', () => {
  const settings = h.playlist.settings
  afterEach(() => { h.playlist.settings = settings })

  it.each([false, true])('is left looping until there is a second one (finish videos: %s)', async (finishVideos) => {
    h.playlist.settings = { ...settings, finishVideos } as never
    h.playlist.items = [{ wallpaperId: 'a' }]
    h.videos = { a: 300 }
    const player = await boot()
    player.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(showWallpaper).toHaveBeenCalledTimes(1)

    h.playlist.items = [{ wallpaperId: 'a' }, { wallpaperId: 'b' }]
    player.playlistEdited('p')
    await vi.advanceTimersByTimeAsync(2 * 301_000)
    expect(showWallpaper.mock.calls.some(([wallpaper]) => wallpaper.id === 'b')).toBe(true)
  })

  it('comes back after its engine went away without a crash', async () => {
    h.playlist.items = [{ wallpaperId: 'a' }]
    const player = await boot()
    player.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(3 * 61_000)
    expect(showWallpaper).toHaveBeenCalledTimes(1)

    h.engineUp = false
    delete h.assignments['DP-1']
    await vi.advanceTimersByTimeAsync(61_000)
    expect(showWallpaper).toHaveBeenCalledTimes(2)
  })

  it('is tried again when it did not come up', async () => {
    h.playlist.items = [{ wallpaperId: 'a' }]
    showWallpaper.mockRejectedValueOnce(new Error('no engine'))
    vi.spyOn(console, 'error').mockImplementationOnce(() => undefined)
    const player = await boot()
    player.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(61_000)
    expect(showWallpaper).toHaveBeenCalledTimes(2)
  })
})

describe('a day and night playlist', () => {
  const plain = { ...h.playlist.settings }
  const dayNight = { source: 'times', sunrise: 7 * 60, sunset: 19 * 60 }
  const settings = (patch: Record<string, unknown>) => { h.playlist.settings = { ...plain, defaultDurationSec: 7200, ...patch } }
  const shown = () => showWallpaper.mock.calls.map(([wallpaper]) => wallpaper.id)

  beforeEach(() => {
    vi.setSystemTime(new Date(2026, 5, 1, 12, 0, 0))
    h.playlist.items = ['a', 'b', 'n1', 'n2'].map((wallpaperId) => ({ wallpaperId, night: wallpaperId.startsWith('n') || undefined }) as never)
    settings({ dayNight })
  })
  afterEach(() => { h.playlist.settings = plain })

  async function playing() {
    const player = await boot()
    player.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    showWallpaper.mockClear()
    return player
  }

  describe('that follows the theme', () => {
    beforeEach(() => { settings({ dayNight: { ...dayNight, source: 'theme' } }) })
    afterEach(() => {
      h.dark = false
      h.refresh = async () => {}
    })

    it('changes lists once the desktop has answered', async () => {
      await playing()
      h.refresh = async () => { h.dark = true }
      await vi.advanceTimersByTimeAsync(61_000)
      expect(shown()).toEqual(['n1'])
    })

    it('goes on with one look a minute when it was rescheduled while the desktop was asked', async () => {
      const player = await playing()
      const answers: (() => void)[] = []
      let asked = 0
      h.refresh = () => {
        asked++
        return new Promise((resolve) => { answers.push(resolve) })
      }
      await vi.advanceTimersByTimeAsync(61_000)
      expect(asked).toBe(1)
      await player.nextItem('DP-1')
      answers.forEach((answer) => { answer() })
      h.refresh = async () => { asked++ }
      await vi.advanceTimersByTimeAsync(3 * 60_000)
      expect(asked).toBe(4)
      expect(shown()).toEqual(['b'])
    })
  })

  it('changes to the night list at sunset', async () => {
    vi.setSystemTime(new Date(2026, 5, 1, 18, 58, 30))
    const player = await playing()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(shown()).toEqual([])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(shown()).toEqual(['n1'])
    expect(player.getPlaybackState().order).toEqual(['n1', 'n2'])
  })

  it('shows a picked item of the other list, holds it and goes back after that list', async () => {
    const player = await playing()
    await player.playItem('p', 'n2', 'DP-1')
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(shown()).toEqual(['n2'])
    await player.nextItem('DP-1')
    expect(shown()).toEqual(['n2', 'a'])
  })

  it('shows a picked item of the other list on a screen it did not play on', async () => {
    const player = await boot()
    await player.playItem('p', 'n1', 'DP-1')
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(shown()).toEqual(['n1'])
  })

  it('counts logins over the list that is up', async () => {
    settings({ dayNight, mode: 'logon' })
    h.disk.data = { players: {}, activePlaylistId: null, logon: { p: { index: 1, session: 'earlier' } } }
    const player = await playing()
    const { currentIndex, order } = player.getPlaybackState()
    expect(order).toEqual(['a', 'b'])
    expect(currentIndex).toBeLessThan(2)
  })

  it('does not take the flag of what played on the screen before', async () => {
    vi.setSystemTime(new Date(2026, 5, 1, 12, 0, 0))
    const player = await playing()
    player.pausePlaylist('DP-1')
    vi.setSystemTime(new Date(2026, 5, 1, 22, 0, 0))
    player.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(3 * 60_000)
    expect(shown()).toEqual(['n1'])
  })

  it('drops the other list when it is switched on while playing, without a restart', async () => {
    settings({})
    const player = await playing()
    settings({ dayNight })
    player.playlistEdited('p')
    await vi.advanceTimersByTimeAsync(3 * 60_000)
    expect(shown()).toEqual([])
    expect(player.getPlaybackState().order).toEqual(['a', 'b'])
  })

  it('leaves an item of the other list when it is switched on', async () => {
    settings({})
    const player = await playing()
    await player.playItem('p', 'n1', 'DP-1')
    settings({ dayNight })
    player.playlistEdited('p')
    await vi.advanceTimersByTimeAsync(61_000)
    expect(shown()).toEqual(['n1', 'a'])
  })

  it('holds a pick made at night on a playlist that was paused by day', async () => {
    const player = await playing()
    player.pausePlaylist('DP-1')
    vi.setSystemTime(new Date(2026, 5, 1, 22, 0, 0))
    await player.playItem('p', 'n2', 'DP-1')
    await vi.advanceTimersByTimeAsync(3 * 60_000)
    expect(shown()).toEqual(['n2'])
  })

  it('keeps the item it is paused on over a restart, and changes lists once it plays again', async () => {
    const first = await playing()
    first.pausePlaylist('DP-1')
    vi.setSystemTime(new Date(2026, 5, 1, 22, 0, 0))
    const second = await boot()
    second.initPlaylistPlayer()
    expect(second.getPlaybackState().currentItemId).toBe('a')
    expect(second.restoreVolume('DP-1', 'a')).toBe(80)
    second.resumePlaylist('DP-1')
    await vi.advanceTimersByTimeAsync(61_000)
    expect(shown()).toEqual(['n1'])
  })

  it('leaves the only item of a list alone until the other list or a second item comes', async () => {
    h.playlist.items = [{ wallpaperId: 'a' }, { wallpaperId: 'n1', night: true } as never]
    settings({ dayNight, defaultDurationSec: 600 })
    const player = await playing()
    await vi.advanceTimersByTimeAsync(65 * 60_000)
    expect(shown()).toEqual([])
    h.playlist.items = [{ wallpaperId: 'a' }, { wallpaperId: 'b' }, { wallpaperId: 'n1', night: true } as never]
    player.playlistEdited('p')
    await vi.advanceTimersByTimeAsync(11 * 60_000)
    expect(shown()).toEqual(['a'])
    vi.setSystemTime(new Date(2026, 5, 1, 19, 0, 0))
    await vi.advanceTimersByTimeAsync(61_000)
    expect(shown()).toEqual(['a', 'n1'])
  })

  it('starts the night list once when a round ends before the look at the clock', async () => {
    settings({ dayNight, defaultDurationSec: 40 })
    const player = await playing()
    await player.nextItem('DP-1')
    showWallpaper.mockClear()
    vi.setSystemTime(new Date(2026, 5, 1, 22, 0, 0))
    await vi.advanceTimersByTimeAsync(65_000)
    expect(shown()).toEqual(['n1'])
    await vi.advanceTimersByTimeAsync(20_000)
    expect(shown()).toEqual(['n1', 'n2'])
  })

  describe('whose items are marked while it plays', () => {
    const marked = () => { h.playlist.items = ['a', 'n1', 'b', 'n2'].map((wallpaperId) => ({ wallpaperId, night: wallpaperId.startsWith('n') || undefined }) as never) }
    beforeEach(() => {
      h.playlist.items = ['a', 'n1', 'b', 'n2'].map((wallpaperId) => ({ wallpaperId }) as never)
      settings({ dayNight, defaultDurationSec: 300 })
    })

    it('leaves the night items out by day', async () => {
      const player = await playing()
      marked()
      player.playlistEdited('p')
      expect(player.getPlaybackState().order).toEqual(['a', 'b'])
      await vi.advanceTimersByTimeAsync(11 * 60_000)
      expect(shown()).toEqual(['b', 'a'])
    })

    it('goes over to the list that is up from an item of the other one', async () => {
      vi.setSystemTime(new Date(2026, 5, 1, 22, 0, 30))
      const player = await playing()
      marked()
      player.playlistEdited('p')
      await vi.advanceTimersByTimeAsync(31_000)
      expect(shown()).toEqual(['n1'])
    })

    it('still holds a pick of the other list', async () => {
      vi.setSystemTime(new Date(2026, 5, 1, 22, 0, 0))
      const player = await playing()
      marked()
      player.playlistEdited('p')
      await player.playItem('p', 'b', 'DP-1')
      await vi.advanceTimersByTimeAsync(4 * 60_000)
      expect(shown()).toEqual(['b'])
    })
  })

  it('goes on at sunset when there is no night list', async () => {
    h.playlist.items = [{ wallpaperId: 'a' }, { wallpaperId: 'b' }]
    vi.setSystemTime(new Date(2026, 5, 1, 18, 58, 30))
    await playing()
    await vi.advanceTimersByTimeAsync(3 * 60_000)
    expect(shown()).toEqual([])
  })
})

describe('finishing videos', () => {
  const finish = (finishVideos: boolean) => { h.playlist.settings = { ...h.playlist.settings, finishVideos } as typeof h.playlist.settings }
  const shown = () => showWallpaper.mock.calls.map(([w]) => w.id)

  beforeEach(() => {
    finish(true)
    h.videos = { a: 20, b: 200 }
  })
  afterEach(() => { finish(false) })

  async function playing() {
    const player = await boot()
    player.startPlaylist('p', 'DP-1')
    await vi.advanceTimersByTimeAsync(0)
    return player
  }

  it('moves on when a video ends, shorter or longer than the duration, and times the others', async () => {
    await playing()
    await vi.advanceTimersByTimeAsync(19_000)
    expect(shown()).toEqual(['a'])
    await vi.advanceTimersByTimeAsync(2000)
    expect(shown()).toEqual(['a', 'b'])
    await vi.advanceTimersByTimeAsync(198_000)
    expect(shown()).toEqual(['a', 'b'])
    await vi.advanceTimersByTimeAsync(2000)
    expect(shown()).toEqual(['a', 'b', 'c'])
    await vi.advanceTimersByTimeAsync(61_000)
    expect(shown()).toEqual(['a', 'b', 'c', 'a'])
  })

  it('counts the playback speed', async () => {
    h.speed = 0.5
    await playing()
    await vi.advanceTimersByTimeAsync(39_000)
    expect(shown()).toEqual(['a'])
    await vi.advanceTimersByTimeAsync(2000)
    expect(shown()).toEqual(['a', 'b'])
  })

  it('ends the round that is playing when it is switched on', async () => {
    finish(false)
    const player = await playing()
    const start = Date.now()
    h.played = () => Date.now() - start
    await vi.advanceTimersByTimeAsync(30_000)
    finish(true)
    player.playlistEdited('p')
    await vi.advanceTimersByTimeAsync(9000)
    expect(shown()).toEqual(['a'])
    await vi.advanceTimersByTimeAsync(1500)
    expect(shown()).toEqual(['a', 'b'])
  })

  it('waits for a video that stands still', async () => {
    h.played = () => 5000
    await playing()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(shown()).toEqual(['a'])
    h.played = () => 20_000
    await vi.advanceTimersByTimeAsync(16_000)
    expect(shown()).toEqual(['a', 'b'])
  })

  it('plays one that was switched in during a pause to its end', async () => {
    h.played = () => 0
    await playing()
    await vi.advanceTimersByTimeAsync(90_000)
    expect(shown()).toEqual(['a'])
    const woken = Date.now()
    h.played = () => Date.now() - woken
    await vi.advanceTimersByTimeAsync(19_000)
    expect(shown()).toEqual(['a'])
    await vi.advanceTimersByTimeAsync(2000)
    expect(shown()).toEqual(['a', 'b'])
  })

  it('goes by the video of its own screen', async () => {
    const start = Date.now()
    h.played = (screen) => Date.now() - start + (screen === 'DP-1' ? 0 : 19_000)
    await playing()
    await vi.advanceTimersByTimeAsync(15_000)
    expect(shown()).toEqual(['a'])
  })

  it('leaves the only one that can play looping', async () => {
    h.crashed = new Set(['b', 'c'])
    await playing()
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(shown()).toEqual(['a'])
    h.crashed = new Set(['c'])
    await vi.advanceTimersByTimeAsync(2 * 61_000)
    expect(shown()).toEqual(['a', 'b'])
  })

  it('does not cut the only video when a second one is added', async () => {
    h.videos = { a: 300 }
    h.playlist.items = [{ wallpaperId: 'a' }]
    const start = Date.now()
    h.played = () => Date.now() - start
    const player = await playing()
    await vi.advanceTimersByTimeAsync(10_000)
    h.playlist.items = [{ wallpaperId: 'a' }, { wallpaperId: 'b' }]
    player.playlistEdited('p')
    await vi.advanceTimersByTimeAsync(289_000)
    expect(shown()).toEqual(['a'])
    await vi.advanceTimersByTimeAsync(302_000)
    expect(shown()).toContain('b')
  })

  it('waits for one round only when the engine starts again in a later one', async () => {
    const start = Date.now()
    h.played = () => Date.now() - start + 600_000
    await playing()
    await vi.advanceTimersByTimeAsync(5000)
    const again = Date.now()
    h.played = () => Date.now() - again
    await vi.advanceTimersByTimeAsync(38_000)
    expect(shown()).toEqual(['a', 'b'])
  })
})
