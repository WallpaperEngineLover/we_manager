import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  wallpapers: [] as unknown[],
  applyWallpaperMeta: vi.fn<(w: unknown, opts: unknown) => Promise<void>>(),
  clearAssignment: vi.fn<(screen?: string) => void>(),
  send: vi.fn<(channel: string, payload?: unknown) => void>(),
  notifyCrash: vi.fn<(w: unknown, screen: string, phase: string, outcome: string) => void>(),
  patchCompat: vi.fn<(w: unknown, patch: unknown) => void>(),
  stopLwe: vi.fn<(screen?: string) => Promise<void>>(),
  watchLaunch: vi.fn<(id: string, screen: string, cb: () => void) => void>(),
  hooks: { playlistRecovery: undefined as undefined | ((screen: string, id: string) => boolean), volumeSource: undefined },
  lastAutoRelaunch: new Map<string, number>(),
  launchChecks: new Map<string, ReturnType<typeof setTimeout>>()
}))

vi.mock('./library.service', () => ({
  getAllWallpapers: () => m.wallpapers,
  getWallpaper: (id: string) => (m.wallpapers as { id: string }[]).find((w) => w.id === id)
}))
vi.mock('./wallpaper.service', () => ({ applyWallpaperMeta: m.applyWallpaperMeta }))
vi.mock('./lwe-instances', () => ({ stopLwe: m.stopLwe }))
vi.mock('./lwe-args', () => ({ ALL_SCREENS: '*' }))
vi.mock('./wallpaper-state.service', () => ({ clearAssignment: m.clearAssignment }))
vi.mock('../i18n', () => ({ t: (k: string, params?: { error?: string }) => (params?.error ? `${k}: ${params.error}` : k) }))
vi.mock('./display-state', () => ({
  RELAUNCH_COOLDOWN_MS: 60_000,
  hooks: m.hooks,
  lastAutoRelaunch: m.lastAutoRelaunch,
  launchChecks: m.launchChecks,
  notifyCrash: m.notifyCrash,
  patchCompat: m.patchCompat,
  send: m.send,
  watchLaunch: m.watchLaunch
}))

const { handleExit } = await import('./display-crash')
const { EngineCrashError, EngineStartError } = await import('./lwe-errors')

const wp = { id: 'w1', title: 'Wall', localPath: '/lib/w1', compat: undefined }
const exit = (patch: Record<string, unknown> = {}) => ({
  crashed: true, split: false, screen: 'DP-1', wallpaperPath: '/lib/w1', phase: 'runtime', description: 'sig', log: ['a', 'b'], span: null, ...patch
}) as never
const relaunch = vi.fn<(screen: string) => Promise<unknown>>(() => Promise.resolve())

beforeEach(() => {
  vi.clearAllMocks()
  m.wallpapers = [wp]
  m.hooks.playlistRecovery = undefined
  m.lastAutoRelaunch.clear()
  m.launchChecks.clear()
  m.applyWallpaperMeta.mockResolvedValue(undefined)
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('a clean exit', () => {
  it('clears the screen assignment and tells the window', async () => {
    await handleExit(exit({ crashed: false }), relaunch)
    expect(m.clearAssignment).toHaveBeenCalledWith('DP-1')
    expect(m.send).toHaveBeenCalled()
  })

  it('clears every screen when the engine for all of them ended', async () => {
    await handleExit(exit({ crashed: false, screen: '*' }), relaunch)
    expect(m.clearAssignment).toHaveBeenCalledWith(undefined)
  })

  it('only refreshes the window for a crash of an unknown wallpaper', async () => {
    await handleExit(exit({ wallpaperPath: '/other' }), relaunch)
    expect(m.clearAssignment).not.toHaveBeenCalled()
    expect(m.send).toHaveBeenCalledTimes(1)
  })
})

describe('a crash while hotswapping', () => {
  it('marks the wallpaper and tests a fresh launch', async () => {
    await handleExit(exit({ phase: 'hotswap' }), relaunch)
    expect(m.patchCompat).toHaveBeenCalledWith(wp, expect.objectContaining({ hotswapCrash: true }))
    expect(m.applyWallpaperMeta).toHaveBeenCalledWith(wp, expect.objectContaining({ forceFresh: true, screen: 'DP-1' }))
    expect(m.notifyCrash).toHaveBeenCalledWith(wp, 'DP-1', 'hotswap', 'crash.hotswapTesting')
    m.watchLaunch.mock.calls[0][2]()
    expect(m.notifyCrash).toHaveBeenCalledWith(wp, 'DP-1', 'hotswap', 'crash.hotswapFreshWorks')
  })

  it('stops quietly when the fresh launch fails too', async () => {
    m.applyWallpaperMeta.mockRejectedValue(new EngineCrashError('no'))
    await handleExit(exit({ phase: 'hotswap' }), relaunch)
    expect(m.notifyCrash).not.toHaveBeenCalled()
    expect(m.stopLwe).not.toHaveBeenCalled()
  })

  it('takes the mark back and clears the screen when nothing could be launched', async () => {
    m.applyWallpaperMeta.mockRejectedValue(new Error('base missing'))
    await handleExit(exit({ phase: 'hotswap' }), relaunch)
    expect(m.patchCompat).toHaveBeenLastCalledWith(wp, { hotswapCrash: undefined, lastCrash: undefined })
    expect(m.clearAssignment).toHaveBeenCalledWith('DP-1')
    expect(m.stopLwe).toHaveBeenCalledWith('DP-1')
    expect(m.notifyCrash).toHaveBeenCalledWith(wp, 'DP-1', 'hotswap', 'crash.notShown: base missing')
    expect(m.send).toHaveBeenCalled()
  })

  it('lets a playlist go on then, but not with an engine that cannot start', async () => {
    m.hooks.playlistRecovery = vi.fn<(screen: string, id: string) => boolean>(() => true)
    m.applyWallpaperMeta.mockRejectedValueOnce(new Error('base missing'))
    await handleExit(exit({ phase: 'hotswap' }), relaunch)
    expect(m.hooks.playlistRecovery).toHaveBeenCalledWith('DP-1', 'w1')
    expect(m.stopLwe).not.toHaveBeenCalled()

    m.applyWallpaperMeta.mockRejectedValueOnce(new EngineStartError('no libfoo.so'))
    await handleExit(exit({ phase: 'hotswap' }), relaunch)
    expect(m.hooks.playlistRecovery).toHaveBeenCalledTimes(1)
    expect(m.stopLwe).toHaveBeenCalledWith('DP-1')
  })
})

describe('a crash at launch', () => {
  it('records it and drops the assignment', async () => {
    await handleExit(exit({ phase: 'launch' }), relaunch)
    expect(m.patchCompat).toHaveBeenCalledWith(wp, expect.objectContaining({ freshLaunch: 'crash' }))
    expect(m.clearAssignment).toHaveBeenCalledWith('DP-1')
    expect(m.notifyCrash).toHaveBeenCalledWith(wp, 'DP-1', 'launch', 'compat.crashes')
  })

  it('says so when a playlist skipped the wallpaper', async () => {
    m.hooks.playlistRecovery = () => true
    await handleExit(exit({ phase: 'launch' }), relaunch)
    expect(m.notifyCrash).toHaveBeenCalledWith(wp, 'DP-1', 'launch', 'crash.launchSkipped')
  })
})

describe('a crash while running', () => {
  it('counts the crash and relaunches once per cooldown', async () => {
    await handleExit(exit(), relaunch)
    expect(m.patchCompat).toHaveBeenCalledWith(wp, expect.objectContaining({ runtimeCrashes: 1 }))
    expect(m.notifyCrash).toHaveBeenCalledWith(wp, 'DP-1', 'runtime', 'crash.runtimeRestarted')
    m.notifyCrash.mockClear()
    await handleExit(exit(), relaunch)
    expect(m.notifyCrash).toHaveBeenCalledWith(wp, 'DP-1', 'runtime', 'compat.unstable')
    expect(m.clearAssignment).toHaveBeenCalledWith('DP-1')
  })

  it('lets a playlist move on instead of relaunching', async () => {
    m.hooks.playlistRecovery = () => true
    await handleExit(exit(), relaunch)
    expect(m.notifyCrash).toHaveBeenCalledWith(wp, 'DP-1', 'runtime', 'crash.runtimeSkipped')
    expect(m.applyWallpaperMeta).not.toHaveBeenCalled()
  })

  it('gives up when the relaunch fails', async () => {
    m.applyWallpaperMeta.mockRejectedValue(new Error('no'))
    await handleExit(exit(), relaunch)
    expect(m.notifyCrash).toHaveBeenCalledWith(wp, 'DP-1', 'runtime', 'compat.unstable')
  })
})

describe('a split screen crash', () => {
  const split = (patch: Record<string, unknown> = {}) => exit({ split: true, ...patch })

  it('restarts the split once during runtime', async () => {
    await handleExit(split(), relaunch)
    expect(relaunch).toHaveBeenCalledWith('DP-1')
    expect(m.send).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ outcome: 'crash.runtimeRestarted' }))
  })

  it('does not restart a split that crashed at launch', async () => {
    await handleExit(split({ phase: 'launch' }), relaunch)
    expect(relaunch).not.toHaveBeenCalled()
    expect(m.clearAssignment).toHaveBeenCalledWith('DP-1')
    expect(m.send).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ outcome: 'compat.crashes' }))
  })

  it('gives up when the restart fails', async () => {
    relaunch.mockRejectedValueOnce(new Error('no'))
    await handleExit(split(), relaunch)
    expect(m.send).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ outcome: 'compat.unstable' }))
  })
})
