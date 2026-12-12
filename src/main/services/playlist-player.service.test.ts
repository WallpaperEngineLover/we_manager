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
  release: (_value: string) => {},
  playlist: {
    id: 'p',
    title: 'p',
    items: [{ wallpaperId: 'a' }, { wallpaperId: 'b', volume: 30 }, { wallpaperId: 'c' }],
    settings: { randomize: false, sortBy: 'manual', defaultDurationSec: 60, defaultVolume: 80 },
    createdAt: 0,
    updatedAt: 0
  }
}))

vi.mock('electron', () => ({ app: { on: () => {} } }))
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
          type: 'scene',
          localPath: `/w/${id}`,
          compat: h.crashed.has(id) ? { freshLaunch: 'crash' } : undefined
        },
  updateWallpaper: () => {}
}))
vi.mock('./lwe-binary', () => ({ getLweStatus: () => ({ installed: h.engineInstalled }) }))
vi.mock('./lwe-instances', () => ({ isLweRunning: () => h.engineUp }))
vi.mock('./config.service', () => ({ getAutostartPlaylistId: () => null, getSkipPlaylistResume: () => h.skipResume }))
vi.mock('./steam.service', () => ({ getFavoriteItemIds: () => [] }))
vi.mock('./wallpaper-state.service', () => ({ getAssignments: () => h.assignments }))
vi.mock('../utils/video', () => ({ findWallpaperVideoFile: () => null, getVideoDurationSec: () => undefined }))

const showWallpaper = vi.fn<(wallpaper: { id: string }, screen: string) => Promise<string>>(async (wallpaper, screen) => {
  const path = h.gate ? await h.gate : ''
  if (!h.overtaken) h.assignments[screen] = wallpaper.id

  return path
})
vi.mock('./display.service', () => ({
  expandScreen: (screen?: string) => (screen && screen !== '*' ? [screen] : h.targets),
  getDisplayTargets: () => h.targets,
  setBusyWallpaperSource: () => {},
  registerDisplayCollaborators: () => {},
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
