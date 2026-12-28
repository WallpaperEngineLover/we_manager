import { beforeEach, describe, expect, it, vi } from 'vitest'

const player = vi.hoisted(() => ({
  getPlaybackState: vi.fn<() => { isPlaying: boolean }>(() => ({ isPlaying: true })),
  getPlaybackStates: vi.fn<(screen?: string) => unknown[]>(() => []),
  nextItem: vi.fn<(screen?: string) => Promise<unknown[]>>(async () => []),
  previousItem: vi.fn<(screen?: string) => Promise<unknown[]>>(async () => []),
  pausePlaylist: vi.fn<(screen?: string) => unknown[]>(() => []),
  resumePlaylist: vi.fn<(screen?: string) => unknown[]>(() => []),
  togglePlayback: vi.fn<(screen?: string) => unknown[]>(() => [])
}))
const setWallpapersPaused = vi.hoisted(() => vi.fn<(paused: boolean) => void>())
vi.mock('./playlist-player.service', () => player)
vi.mock('./playlist-pause.service', () => ({ setWallpapersPaused }))

import { onUserPausedWallpapers, setCommandForwarder, userCommand, userToggle } from './playback-control'

beforeEach(() => {
  vi.clearAllMocks()
  setCommandForwarder(null)
})

describe('playback buttons', () => {
  it('act on this PC when it follows no server', async () => {
    await userCommand('next', ['DP-1', 'DP-2'])
    userToggle()
    expect(player.nextItem.mock.calls).toEqual([['DP-1'], ['DP-2']])
    expect(player.togglePlayback).toHaveBeenCalledOnce()
  })

  it('go to the server once, however many screens this PC has', async () => {
    const sent: string[] = []
    setCommandForwarder((command) => sent.push(command))
    await userCommand('next', ['DP-1', 'DP-2'])
    await userCommand('pause', ['DP-1'])
    expect(sent).toEqual(['next', 'pause'])
    expect(player.nextItem).not.toHaveBeenCalled()
    expect(player.pausePlaylist).not.toHaveBeenCalled()
  })

  it('act on this PC too when the server already does what is asked', async () => {
    const sent: string[] = []
    setCommandForwarder((command) => sent.push(command), () => ({ playlistId: 'p', isPlaying: true, currentItemId: '1', wallpapersPaused: false }))
    await userCommand('resume', ['DP-1'])
    await userCommand('resumeWallpapers')
    expect(player.resumePlaylist.mock.calls).toEqual([['DP-1']])
    expect(setWallpapersPaused).toHaveBeenCalledExactlyOnceWith(false)

    await userCommand('pause')
    await userCommand('pauseWallpapers')
    await userCommand('next')
    expect(player.pausePlaylist).not.toHaveBeenCalled()
    expect(player.nextItem).not.toHaveBeenCalled()
    expect(setWallpapersPaused).toHaveBeenCalledOnce()
    expect(sent).toEqual(['resume', 'resumeWallpapers', 'pause', 'pauseWallpapers', 'next'])
  })

  it('do nothing for an empty list of screens', async () => {
    await userCommand('next', [])
    const sent: string[] = []
    setCommandForwarder((command) => sent.push(command))
    await userCommand('next', [])
    expect(player.nextItem).not.toHaveBeenCalled()
    expect(sent).toEqual([])
  })

  it('say when the user paused the wallpapers of this PC', async () => {
    const paused = vi.fn<() => void>()
    const stop = onUserPausedWallpapers(paused)
    await userCommand('pauseWallpapers')
    expect(setWallpapersPaused).toHaveBeenCalledWith(true)
    expect(paused).toHaveBeenCalledOnce()
    setCommandForwarder(() => {})
    await userCommand('resumeWallpapers')
    expect(paused).toHaveBeenCalledOnce()
    stop()
  })

  it('toggle to what the playlist is not doing', () => {
    const sent: string[] = []
    setCommandForwarder((command) => sent.push(command))
    userToggle()
    player.getPlaybackState.mockReturnValueOnce({ isPlaying: false })
    userToggle()
    expect(sent).toEqual(['pause', 'resume'])
  })
})
