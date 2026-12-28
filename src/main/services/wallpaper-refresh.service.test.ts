import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ScreenAssignment, WallpaperMeta } from '@shared/types'

const m = vi.hoisted(() => ({ shown: [] as unknown[], splits: {} as Record<string, unknown>, unplugged: [] as string[], hooks: { volumeSource: null as null | ((screen: string, id: string) => number | undefined) } }))
const saved = { id: '1', title: 'T', type: 'scene', localPath: '/lib/1' } as WallpaperMeta
const getWallpaper = vi.fn<(id: string) => WallpaperMeta | null>(() => saved)
const hotswapLweSettings = vi.fn<(options: Record<string, unknown>, target: unknown) => Promise<boolean>>()
const liveFpsOf = vi.fn<() => Promise<number | null>>()
const showWallpaper = vi.fn<(wallpaper: WallpaperMeta, screen: string, options: unknown) => Promise<boolean>>()
const showSpan = vi.fn<(wallpaper: WallpaperMeta, screens: string[], options: unknown) => Promise<boolean>>()
const showSplitScreen = vi.fn<(screen: string) => Promise<void>>()

vi.mock('./library.service', () => ({ getWallpaper }))
vi.mock('./config.service', () => ({ getSplitScreens: () => m.splits }))
vi.mock('./display-state', () => ({ hooks: m.hooks }))
vi.mock('./display.service', () => ({
  expandScreen: (screen: string) => (m.unplugged.includes(screen) ? [] : [screen]),
  getScreenAssignments: () => m.shown,
  showSpan,
  showSplitScreen,
  showWallpaper
}))
vi.mock('./lwe-hotswap', () => ({ hotswapLweSettings }))
vi.mock('./wallpaper.service', () => ({ liveFpsOf }))

const { hotswapFromPatch, needsRestart, reachesSplit, refreshWallpaper } = await import('./wallpaper-refresh.service')
const { claimScreen, releaseScreen } = await import('./display-claims')

const on = (...places: (Partial<ScreenAssignment> & { screen: string })[]) => {
  m.shown = places.map((place) => ({ wallpaperId: '1', split: false, span: null, ...place }))
}

beforeEach(() => {
  vi.resetAllMocks()
  getWallpaper.mockReturnValue(saved)
  hotswapLweSettings.mockResolvedValue(true)
  m.hooks.volumeSource = null
  m.splits = {}
  m.unplugged = []
  on({ screen: 'DP-1' })
})
afterEach(() => { vi.useRealTimers() })

describe('sidebar patches', () => {
  it('restarts for settings a running engine only reads at launch', () => {
    expect(needsRestart({ customArgs: '--x' })).toBe(true)
    expect(needsRestart({ disabledEffects: [] })).toBe(true)
    expect(needsRestart({ zoom: 120 })).toBe(false)
  })

  it('knows which settings a split slot takes from the wallpaper', () => {
    expect(reachesSplit({ zoom: 120 })).toBe(true)
    expect(reachesSplit({ alignment: undefined })).toBe(true)
    expect(reachesSplit({ playbackSpeed: 2 })).toBe(false)
  })

  it('maps the x-ray flags to one mode, only when one of them changed', () => {
    expect(hotswapFromPatch({ xrayDisabled: true }).xray).toBe('disabled')
    expect(hotswapFromPatch({ xrayFullReveal: true }).xray).toBe('full')
    expect(hotswapFromPatch({ xrayFullReveal: false }).xray).toBe('normal')
    expect(hotswapFromPatch({ zoom: 100 }).xray).toBeUndefined()
  })

  it('sends the default alignment when it was reset', () => {
    expect(hotswapFromPatch({ alignment: undefined }).alignment).toEqual({ position: 50, x: 50, y: 50, zoom: 100 })
    expect(hotswapFromPatch({ zoom: 1 }).alignment).toBeUndefined()
  })

  it('sends an empty segment list when the trim was cleared', () => {
    expect(hotswapFromPatch({ videoSegments: undefined }).videoSegments).toEqual([])
    expect(hotswapFromPatch({ zoom: 1 }).videoSegments).toBeUndefined()
  })
})

describe('refreshWallpaper', () => {
  it('does nothing for a wallpaper that is on no screen', async () => {
    on({ screen: 'DP-1', wallpaperId: '2' })
    await expect(refreshWallpaper('1', { zoom: 2 })).resolves.toEqual([])
    expect(hotswapLweSettings).not.toHaveBeenCalled()
    expect(showWallpaper).not.toHaveBeenCalled()
  })

  it('changes the running engine and leaves it running', async () => {
    await refreshWallpaper('1', { zoom: 2 })
    expect(hotswapLweSettings).toHaveBeenCalledWith(expect.objectContaining({ zoom: 2 }), { wallpaperPath: '/lib/1' })
    expect(showWallpaper).not.toHaveBeenCalled()
  })

  it('sends the FPS limit the wallpaper has now, and leaves one the engine cannot take to a new start', async () => {
    liveFpsOf.mockResolvedValueOnce(24).mockResolvedValueOnce(null)
    await refreshWallpaper('1', { fpsOverride: undefined })
    expect(hotswapLweSettings).toHaveBeenCalledWith(expect.objectContaining({ fps: 24 }), { wallpaperPath: '/lib/1' })
    await refreshWallpaper('1', { fpsOverride: 144 })
    expect(hotswapLweSettings).toHaveBeenCalledOnce()
    expect(showWallpaper).toHaveBeenCalledOnce()
  })

  it('shows it again where the engine could not take the change, at the volume of a playlist there', async () => {
    hotswapLweSettings.mockResolvedValue(false)
    m.hooks.volumeSource = (screen) => (screen === 'DP-2' ? 15 : undefined)
    on({ screen: 'DP-1' }, { screen: 'DP-2' }, { screen: 'DP-3', wallpaperId: '2' })
    await refreshWallpaper('1', { zoom: 2 })
    expect(showWallpaper.mock.calls).toEqual([[saved, 'DP-1', { volume: undefined }], [saved, 'DP-2', { volume: 15 }]])
  })

  it('leaves out a screen that is unplugged, without a warning', async () => {
    m.unplugged = ['DP-2']
    on({ screen: 'DP-1' }, { screen: 'DP-2' })
    await expect(refreshWallpaper('1', { customArgs: '--x' })).resolves.toEqual([])
    expect(showWallpaper.mock.calls.map((call) => call[1])).toEqual(['DP-1'])
  })

  it('does not try a change the engine only reads at launch', async () => {
    await refreshWallpaper('1', { customArgs: '--x' })
    expect(hotswapLweSettings).not.toHaveBeenCalled()
    expect(showWallpaper).toHaveBeenCalledOnce()
  })

  it('shows a span once, and a split only for its layout', async () => {
    on({ screen: 'A', span: ['A', 'B'] }, { screen: 'B', span: ['A', 'B'] }, { screen: 'C', split: true })
    await refreshWallpaper('1', { customArgs: '--x' })
    expect(showSpan.mock.calls.map((call) => call[1])).toEqual([['A', 'B']])
    expect(showSplitScreen).not.toHaveBeenCalled()
    hotswapLweSettings.mockResolvedValue(false)
    await refreshWallpaper('1', { zoom: 2 })
    expect(showSplitScreen).toHaveBeenCalledWith('C')
  })

  it('shows a split again for the layout of a wallpaper past its first slot, also when another screen took it live', async () => {
    m.splits = { C: { layout: 'aspect', slots: [{ wallpaperId: '2' }, { wallpaperId: '1' }] } }
    on({ screen: 'A' }, { screen: 'C', wallpaperId: '2', split: true })
    await refreshWallpaper('1', { playbackSpeed: 2 })
    expect(showSplitScreen).not.toHaveBeenCalled()
    await refreshWallpaper('1', { zoom: 2 })
    expect(showSplitScreen.mock.calls).toEqual([['C']])
    expect(showWallpaper).not.toHaveBeenCalled()
  })

  it('waits for a launch on its way and gives way to the wallpaper it brings', async () => {
    vi.useFakeTimers()
    const stamp = claimScreen('DP-1')
    const refreshed = refreshWallpaper('1', { customArgs: '--x' })
    await vi.advanceTimersByTimeAsync(1000)
    expect(showWallpaper).not.toHaveBeenCalled()
    on({ screen: 'DP-1', wallpaperId: '2' })
    releaseScreen('DP-1', stamp)
    await vi.advanceTimersByTimeAsync(1000)
    await refreshed
    expect(showWallpaper).not.toHaveBeenCalled()
  })

  it('keeps a split or a span that a launch on its way made of the screen', async () => {
    vi.useFakeTimers()
    const after = async (landed: Partial<ScreenAssignment>, patch: Partial<WallpaperMeta>) => {
      on({ screen: 'DP-1' })
      const stamp = claimScreen('DP-1')
      const refreshed = refreshWallpaper('1', patch)
      await vi.advanceTimersByTimeAsync(1000)
      on({ screen: 'DP-1', ...landed })
      releaseScreen('DP-1', stamp)
      await vi.advanceTimersByTimeAsync(1000)
      await refreshed
    }
    await after({ split: true }, { customArgs: '--x' })
    expect(showSplitScreen).not.toHaveBeenCalled()
    await after({ span: ['DP-0', 'DP-1'] }, { customArgs: '--x' })
    expect(showSpan).toHaveBeenCalledWith(saved, ['DP-0', 'DP-1'], { volume: undefined })
    expect(showWallpaper).not.toHaveBeenCalled()
  })

  it('still brings the change after a launch that took long', async () => {
    vi.useFakeTimers()
    const stamp = claimScreen('DP-1')
    const refreshed = refreshWallpaper('1', { customArgs: '--x' })
    await vi.advanceTimersByTimeAsync(40_000)
    releaseScreen('DP-1', stamp)
    await vi.advanceTimersByTimeAsync(1000)
    await refreshed
    expect(showWallpaper).toHaveBeenCalledOnce()
  })

  it('reports a failure and carries on with the other screens', async () => {
    showWallpaper.mockRejectedValueOnce(new Error('engine crashed'))
    on({ screen: 'DP-1' }, { screen: 'DP-2' })
    await expect(refreshWallpaper('1', { customArgs: '--x' })).resolves.toEqual(['engine crashed'])
    expect(showWallpaper).toHaveBeenCalledTimes(2)
  })
})
