import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ScreenAction } from '@shared/types'

const h = vi.hoisted(() => ({
  targets: ['DP-1', 'DP-2'],
  mode: 'per-screen',
  assignments: {} as Record<string, string>,
  splitScreens: new Set<string>(),
  spans: [] as string[][],
  spanShown: false,
  playing: [] as { screen: string; playlistId: string; isPlaying: boolean; currentItemId?: string }[],
  profiles: {} as Record<string, unknown>,
  library: new Set(['a', 'b']),
  missing: new Set<string>(),
  playlists: {} as Record<string, { items: unknown[] }>,
  splits: {} as Record<string, { slots: { wallpaperId: string }[] }>
}))

vi.mock('../utils/safeStore', () => ({ openStore: () => ({ get: () => [], set: () => {} }) }))
vi.mock('../i18n', () => ({ t: (key: string) => key }))
vi.mock('./library.service', () => ({
  getWallpaper: (id: string) => (h.library.has(id) ? { id, title: id, localPath: id } : undefined),
  countApplied: () => {}
}))
vi.mock('./playlist-order', () => ({ available: (id: string) => h.library.has(id) && !h.missing.has(id) }))
vi.mock('./playlist.service', () => ({ getPlaylist: (id: string) => h.playlists[id] }))
vi.mock('./config.service', () => ({ getDisplayMode: () => h.mode, getSplitScreens: () => h.splits }))
vi.mock('./wallpaper-state.service', () => ({
  getAssignments: () => h.assignments,
  isSplitActive: (screen: string) => h.splitScreens.has(screen),
  spanGroupOf: (screen: string) => h.spans.find((group) => group.includes(screen)) ?? null
}))
vi.mock('./playlist-player.service', () => ({
  getPlaybackStates: () => h.playing,
  returnToPlaylist: vi.fn<() => Promise<boolean>>(async () => true),
  startPlaylist: vi.fn<() => void>(),
  stopPlaylist: vi.fn<() => void>()
}))

const showSplitScreen = vi.fn<(screen: string, beforeLaunch?: () => void) => Promise<void>>(async () => {})
const showWallpaper = vi.fn<(wallpaper: { id: string }, screen: string) => Promise<string>>(async () => '')
const showSpan = vi.fn<(wallpaper: { id: string }, screens: string[]) => Promise<boolean>>(async () => true)
vi.mock('./display.service', () => ({
  expandScreen: (screen?: string) => (screen && screen !== '*' ? (h.targets.includes(screen) ? [screen] : []) : h.targets),
  getDisplayTargets: () => h.targets,
  isSpanShown: () => h.spanShown,
  showSpan,
  SpanUnavailableError: class SpanUnavailableError extends Error {},
  showSplitScreen,
  showWallpaper,
  SplitUnavailableError: class SplitUnavailableError extends Error {},
  stopDisplay: async () => {}
}))
vi.mock('./profile.service', async () => {
  const real = await vi.importActual<typeof import('./profile.service')>('./profile.service')
  return { ...real, getProfile: (id: string) => h.profiles[id] }
})

beforeEach(() => {
  h.targets = ['DP-1', 'DP-2']
  h.mode = 'per-screen'
  h.assignments = {}
  h.splitScreens.clear()
  h.spans = []
  h.spanShown = false
  showSpan.mockClear()
  h.playing = []
  h.profiles = {}
  h.missing.clear()
  h.playlists = {}
  h.splits = {}
  showSplitScreen.mockReset()
  showWallpaper.mockClear()
})

describe('what a screen goes back to', () => {
  it('is its split when one is showing, with the first wallpaper to fall back on', async () => {
    const { currentScreenAction } = await import('./profile.service')
    h.assignments = { 'DP-1': 'a', 'DP-2': 'b' }
    h.splitScreens.add('DP-1')

    expect(currentScreenAction('DP-1')).toEqual({ type: 'split', wallpaperId: 'a' })
    expect(currentScreenAction('DP-2')).toEqual({ type: 'wallpaper', wallpaperId: 'b' })
  })

  it('stays its playlist while one plays on the split screen', async () => {
    const { currentScreenAction } = await import('./profile.service')
    h.assignments = { 'DP-1': 'a' }
    h.splitScreens.add('DP-1')
    h.playing = [{ screen: 'DP-1', playlistId: 'p', isPlaying: true }]

    expect(currentScreenAction('DP-1')).toEqual({ type: 'playlist', playlistId: 'p' })
  })
})

describe('the place of a playlist', () => {
  it('is kept for going back, and so is a pause, but not in a profile', async () => {
    const { captureProfile, captureScreens } = await import('./profile.service')
    h.assignments = { 'DP-1': 'a', 'DP-2': 'b' }
    h.playing = [
      { screen: 'DP-1', playlistId: 'p', isPlaying: true, currentItemId: 'a' },
      { screen: 'DP-2', playlistId: 'p', isPlaying: false, currentItemId: 'b' }
    ]

    expect(captureScreens(['DP-1', 'DP-2'])).toEqual({
      'DP-1': { type: 'playlist', playlistId: 'p', itemId: 'a' },
      'DP-2': { type: 'playlist', playlistId: 'p', itemId: 'b', paused: true }
    })
    expect(captureProfile('now').screens).toEqual({ 'DP-1': { type: 'playlist', playlistId: 'p' }, 'DP-2': { type: 'wallpaper', wallpaperId: 'b' } })
  })

  it('is no longer the one of a paused playlist whose screen shows something else', async () => {
    const { captureScreens } = await import('./profile.service')
    h.assignments = { 'DP-1': 'b' }
    h.playing = [{ screen: 'DP-1', playlistId: 'p', isPlaying: false, currentItemId: 'a' }]
    expect(captureScreens(['DP-1'])).toEqual({ 'DP-1': { type: 'wallpaper', wallpaperId: 'b' } })
  })

  it('is where a playlist goes on', async () => {
    const { runScreenAction } = await import('./rule-actions.service')
    const { returnToPlaylist, startPlaylist } = await import('./playlist-player.service')
    h.playlists = { p: { items: [{}] } }
    await runScreenAction({ type: 'playlist', playlistId: 'p', itemId: 'b', paused: true }, 'DP-1')
    expect(returnToPlaylist).toHaveBeenCalledExactlyOnceWith('p', 'DP-1', 'b', true)
    expect(startPlaylist).not.toHaveBeenCalled()
    await runScreenAction({ type: 'playlist', playlistId: 'p' }, 'DP-1')
    expect(startPlaylist).toHaveBeenCalledExactlyOnceWith('p', 'DP-1')
  })

  it('is its start when it cannot go on there, and for a paused one the wallpaper', async () => {
    const { runScreenAction } = await import('./rule-actions.service')
    const { returnToPlaylist, startPlaylist } = await import('./playlist-player.service')
    vi.mocked(startPlaylist).mockClear()
    vi.mocked(returnToPlaylist).mockResolvedValue(false)
    h.playlists = { p: { items: [{}] } }
    await runScreenAction({ type: 'playlist', playlistId: 'gone', itemId: 'b', paused: true }, 'DP-1')
    expect(showWallpaper).toHaveBeenCalledWith(expect.objectContaining({ id: 'b' }), 'DP-1', expect.anything())
    expect(startPlaylist).not.toHaveBeenCalled()
    await runScreenAction({ type: 'playlist', playlistId: 'p', itemId: 'b' }, 'DP-1')
    expect(startPlaylist).toHaveBeenCalledExactlyOnceWith('p', 'DP-1')
    await expect(runScreenAction({ type: 'playlist', playlistId: 'gone', itemId: 'b' }, 'DP-1')).rejects.toThrow('rules.playlistGone')
    vi.mocked(returnToPlaylist).mockResolvedValue(true)
  })
})

describe('a wallpaper on a drive that is not mounted', () => {
  it('is not launched, and the playlist on the screen goes on', async () => {
    const { runScreenAction } = await import('./rule-actions.service')
    const { stopPlaylist } = await import('./playlist-player.service')
    vi.mocked(stopPlaylist).mockClear()
    h.missing.add('a')
    await expect(runScreenAction({ type: 'wallpaper', wallpaperId: 'a' }, 'DP-1')).rejects.toThrow('rules.wallpaperMissing')
    await expect(runScreenAction({ type: 'span', wallpaperId: 'a', screens: ['DP-1', 'DP-2'] }, 'DP-1')).rejects.toThrow('rules.wallpaperMissing')
    expect(showWallpaper).not.toHaveBeenCalled()
    expect(showSpan).not.toHaveBeenCalled()
    expect(stopPlaylist).not.toHaveBeenCalled()
  })
})

describe('going back to a span group', () => {
  it('describes every screen of the group the same way', async () => {
    const { currentScreenAction } = await import('./profile.service')
    h.assignments = { 'DP-1': 'a', 'DP-2': 'a' }
    h.spans = [['DP-1', 'DP-2']]

    expect(currentScreenAction('DP-1')).toEqual({ type: 'span', wallpaperId: 'a', screens: ['DP-1', 'DP-2'] })
    expect(currentScreenAction('DP-2')).toEqual({ type: 'span', wallpaperId: 'a', screens: ['DP-1', 'DP-2'] })
  })

  it('shows the group again, once for however many screens name it', async () => {
    const { runScreenAction } = await import('./rule-actions.service')
    const action: ScreenAction = { type: 'span', wallpaperId: 'a', screens: ['DP-1', 'DP-2'] }

    await runScreenAction(action, 'DP-1')
    expect(showSpan).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }), ['DP-1', 'DP-2'], expect.anything())

    h.spanShown = true
    await runScreenAction(action, 'DP-2')
    expect(showSpan).toHaveBeenCalledTimes(1)
  })

  it('shows the wallpaper on the screen when the group can not be shown any more', async () => {
    const { runScreenAction } = await import('./rule-actions.service')
    const { SpanUnavailableError } = await import('./display.service')
    showSpan.mockRejectedValueOnce(new SpanUnavailableError('gone'))
    vi.spyOn(console, 'error').mockImplementation(() => {})

    await runScreenAction({ type: 'span', wallpaperId: 'a', screens: ['DP-1', 'DP-2'] }, 'DP-1')

    expect(showWallpaper).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }), 'DP-1', expect.anything())
  })
})

describe('going back to a split', () => {
  it('shows the split again', async () => {
    const { runScreenAction } = await import('./rule-actions.service')

    await runScreenAction({ type: 'split', wallpaperId: 'a' }, 'DP-1')

    expect(showSplitScreen).toHaveBeenCalledWith('DP-1', expect.any(Function), 'once', true)
    expect(showWallpaper).not.toHaveBeenCalled()
  })

  it('keeps the wallpapers of its slots from being optimized or deleted while it starts', async () => {
    const { runScreenAction, runningWallpaperIds } = await import('./rule-actions.service')
    h.splits = { 'DP-1': { slots: [{ wallpaperId: 'a' }, { wallpaperId: 'b' }] } }
    let during: string[] = []
    showSplitScreen.mockImplementationOnce(async () => { during = runningWallpaperIds() })

    await runScreenAction({ type: 'split', wallpaperId: 'a' }, 'DP-1')

    expect(during.sort()).toEqual(['a', 'b'])
    expect(runningWallpaperIds()).toEqual([])
  })

  it('shows its first wallpaper when the split can not be shown any more', async () => {
    const { runScreenAction } = await import('./rule-actions.service')
    const { SplitUnavailableError } = await import('./display.service')
    showSplitScreen.mockRejectedValueOnce(new SplitUnavailableError('split.empty'))

    await runScreenAction({ type: 'split', wallpaperId: 'a' }, 'DP-1')

    expect(showWallpaper).toHaveBeenCalledTimes(1)
    expect(showWallpaper.mock.calls[0][0].id).toBe('a')
    expect(showWallpaper.mock.calls[0][1]).toBe('DP-1')
  })

  it('fails, to be tried again, when the launch of the split failed', async () => {
    const { runScreenAction } = await import('./rule-actions.service')
    showSplitScreen.mockRejectedValueOnce(new Error('engine exited'))

    await expect(runScreenAction({ type: 'split', wallpaperId: 'a' }, 'DP-1')).rejects.toThrow('engine exited')
    expect(showWallpaper).not.toHaveBeenCalled()
  })

  it('fails when the split and its first wallpaper are both gone', async () => {
    const { runScreenAction } = await import('./rule-actions.service')
    const { SplitUnavailableError } = await import('./display.service')
    showSplitScreen.mockRejectedValueOnce(new SplitUnavailableError('split.empty'))

    await expect(runScreenAction({ type: 'split', wallpaperId: 'gone' }, 'DP-1')).rejects.toThrow('rules.wallpaperGone')
  })
})

describe('a rule made for one screen', () => {
  it.each(['shared', 'span'])('runs on all screens in the %s mode', async (mode) => {
    const { actionScreens, runAction } = await import('./rule-actions.service')
    h.mode = mode
    h.targets = ['*']
    expect(actionScreens({ type: 'wallpaper', wallpaperId: 'a' }, 'DP-2')).toEqual(['*'])
    await runAction({ type: 'wallpaper', wallpaperId: 'a' }, 'DP-2')
    expect(showWallpaper).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }), '*', expect.anything())
  })

  it('stays on its screen in the per-screen mode, also while no screen is found', async () => {
    const { actionScreens, runAction } = await import('./rule-actions.service')
    await runAction({ type: 'wallpaper', wallpaperId: 'a' }, 'DP-2')
    expect(showWallpaper).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }), 'DP-2', expect.anything())
    h.targets = ['*']
    expect(actionScreens({ type: 'wallpaper', wallpaperId: 'a' }, 'DP-2')).toEqual([])
  })
})

describe('the screens an action touches', () => {
  it('are the screens a profile names, not the rule screen left over in the editor', async () => {
    const { actionScreens } = await import('./rule-actions.service')
    h.profiles.p = { id: 'p', name: 'p', screens: { 'DP-1': { type: 'stop' } } }

    expect(actionScreens({ type: 'profile', profileId: 'p' }, '*')).toEqual(['DP-1'])
    expect(actionScreens({ type: 'stop' }, '*')).toEqual(['DP-1', 'DP-2'])
    expect(actionScreens({ type: 'stop' }, 'DP-2')).toEqual(['DP-2'])
  })

  it('are none when it can only fail, so a restore does not leave them empty', async () => {
    const { actionScreens } = await import('./rule-actions.service')
    h.playlists = { full: { items: [{}] }, empty: { items: [] } }
    h.missing.add('b')
    expect(actionScreens({ type: 'wallpaper', wallpaperId: 'a' }, 'DP-1')).toEqual(['DP-1'])
    expect(actionScreens({ type: 'wallpaper', wallpaperId: 'b' }, 'DP-1')).toEqual([])
    expect(actionScreens({ type: 'wallpaper', wallpaperId: 'gone' }, 'DP-1')).toEqual([])
    expect(actionScreens({ type: 'playlist', playlistId: 'full' }, 'DP-1')).toEqual(['DP-1'])
    expect(actionScreens({ type: 'playlist', playlistId: 'empty' }, 'DP-1')).toEqual([])
    expect(actionScreens({ type: 'playlist', playlistId: 'gone' }, 'DP-1')).toEqual([])
    h.profiles.p = { id: 'p', name: 'p', screens: { 'DP-1': { type: 'wallpaper', wallpaperId: 'gone' }, 'DP-2': { type: 'stop' } } }
    expect(actionScreens({ type: 'profile', profileId: 'p' }, '*')).toEqual(['DP-2'])
  })
})
