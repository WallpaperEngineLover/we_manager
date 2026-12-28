// @vitest-environment jsdom
import { act } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Playlist, PlaylistPlaybackState } from '@shared/types'
import { installElectronApi, type FakeElectronApi } from '../../test-utils/electronApi'
import { renderHookWithProviders } from '../../test-utils/render'
import { usePlaylistEdits } from './usePlaylistEdits'
import { usePlaylistPlayback } from './usePlaylistPlayback'

let fake: FakeElectronApi

const playlist = { id: 'pl', title: 'P', items: [{ wallpaperId: 'a' }, { wallpaperId: 'b' }, { wallpaperId: 'c' }] } as Playlist
const state = (extra: Partial<PlaylistPlaybackState> = {}) => ({ playlistId: 'pl', screen: 'DP-1', isPlaying: true, currentItemId: 'a', ...extra }) as PlaylistPlaybackState

beforeEach(() => { fake = installElectronApi() })

describe('usePlaylistEdits', () => {
  function setup(p: Playlist | null = playlist) {
    return renderHookWithProviders(() => usePlaylistEdits(p))
  }

  it('sends settings, items and per-item changes for the open playlist and refreshes', async () => {
    const { result, client } = setup()
    const spy = vi.spyOn(client, 'invalidateQueries')
    await act(async () => { await result.current.updateSettings({ randomize: true }) })
    await act(async () => { await result.current.addItems(['x']) })
    await act(async () => { await result.current.removeItem('a') })
    await act(async () => { await result.current.updateItem('b', { volume: 5 }) })
    expect(fake.api.playlist.updateSettings).toHaveBeenCalledWith('pl', { randomize: true })
    expect(fake.api.playlist.addItems).toHaveBeenCalledWith('pl', ['x'])
    expect(fake.api.playlist.removeItems).toHaveBeenCalledWith('pl', ['a'])
    expect(fake.api.playlist.updateItem).toHaveBeenCalledWith('pl', 'b', { volume: 5 })
    expect(spy).toHaveBeenCalledTimes(4)
  })

  it('does nothing without an open playlist', async () => {
    const { result } = setup(null)
    await act(async () => { await result.current.updateSettings({}); await result.current.addItems(['x']); await result.current.removeItem('a'); await result.current.updateItem('a', {}) })
    expect(fake.api.playlist.updateSettings).not.toHaveBeenCalled()
    expect(fake.api.playlist.addItems).not.toHaveBeenCalled()
  })

  it('moves an item before or after another', async () => {
    const { result } = setup()
    await act(async () => { await result.current.moveItem('a', 'c', true) })
    expect(fake.api.playlist.reorderItems).toHaveBeenLastCalledWith('pl', ['b', 'c', 'a'])
    await act(async () => { await result.current.moveItem('c', 'b', false) })
    expect(fake.api.playlist.reorderItems).toHaveBeenLastCalledWith('pl', ['a', 'c', 'b'])
  })
})

describe('usePlaylistPlayback', () => {
  function setup(states: PlaylistPlaybackState[], screen = '*', p: Playlist | null = playlist) {
    return renderHookWithProviders(() => usePlaylistPlayback(p, screen, states))
  }

  it('works out what is active', () => {
    const { result } = setup([state(), state({ playlistId: 'other', screen: 'DP-2' }), state({ screen: 'DP-3', isPlaying: false, currentItemId: 'b' })])
    expect(result.current.thisStates).toHaveLength(2)
    expect(result.current.isThisPlaylistActive).toBe(true)
    expect(result.current.isPlaying).toBe(true)
    expect([...result.current.currentItemIds].sort()).toEqual(['a', 'b'])
  })

  it('only looks at the chosen screen', () => {
    const { result } = setup([state(), state({ screen: 'DP-2' })], 'DP-2')
    expect(result.current.thisStates.map((s) => s.screen)).toEqual(['DP-2'])
  })

  it('plays or resumes without restarting what is already on a screen', async () => {
    const idle = setup([])
    await act(async () => { await idle.result.current.playOrResume() })
    expect(fake.api.playlist.start).toHaveBeenCalledOnce()
    const paused = setup([state({ screen: 'DP-1', isPlaying: false })])
    await act(async () => { await paused.result.current.playOrResume() })
    expect(fake.api.playlist.resume).toHaveBeenCalledWith(['DP-1'])
    const playing = setup([state()])
    await act(async () => { await playing.result.current.playOrResume() })
    expect(fake.api.playlist.start).toHaveBeenCalledOnce()
    expect(fake.api.playlist.resume).toHaveBeenCalledOnce()
    expect(fake.api.playlist.pause).not.toHaveBeenCalled()
  })

  it('starts on the chosen screen and shows a failure', async () => {
    const { result } = setup([], 'DP-1')
    await act(async () => { await result.current.play() })
    expect(fake.api.playlist.start).toHaveBeenCalledWith('pl', 'DP-1')
    expect(result.current.error).toBeNull()
    fake.api.playlist.start.mockRejectedValueOnce(new Error('empty playlist'))
    await act(async () => { await result.current.play() })
    expect(result.current.error).toBe('empty playlist')
  })

  it('shows a failure only for its own playlist', async () => {
    fake.api.playlist.start.mockRejectedValueOnce(new Error('no screen'))
    const { result, rerender } = renderHookWithProviders(({ p }: { p: Playlist }) => usePlaylistPlayback(p, '*', []), { initialProps: { p: playlist } })
    await act(async () => { await result.current.play() })
    expect(result.current.error).toBe('no screen')
    rerender({ p: { ...playlist, id: 'other' } })
    expect(result.current.error).toBeNull()
  })

  it('does not start without a playlist', async () => {
    const { result } = setup([], '*', null)
    await act(async () => { await result.current.play(); await result.current.playItem('a') })
    expect(fake.api.playlist.start).not.toHaveBeenCalled()
    expect(fake.api.playlist.playItem).not.toHaveBeenCalled()
  })

  it('pauses an item that is playing, otherwise plays it', async () => {
    const { result } = setup([state({ currentItemId: 'a' }), state({ screen: 'DP-2', currentItemId: 'a' })])
    await act(async () => { await result.current.playItem('a') })
    expect(fake.api.playlist.pause.mock.calls).toEqual([[['DP-1', 'DP-2']]])
    expect(fake.api.playlist.playItem).not.toHaveBeenCalled()
    await act(async () => { await result.current.playItem('b') })
    expect(fake.api.playlist.playItem).toHaveBeenCalledWith('pl', 'b', undefined)
  })

  it('names the screen when playing an item of a playlist that is not running yet', async () => {
    const { result } = setup([], 'DP-1')
    await act(async () => { await result.current.playItem('b') })
    expect(fake.api.playlist.playItem).toHaveBeenCalledWith('pl', 'b', 'DP-1')
  })

  it('plays an item only on the chosen screen of a playlist that runs on several', async () => {
    const { result } = setup([state(), state({ screen: 'DP-2', isPlaying: false })], 'DP-2')
    await act(async () => { await result.current.playItem('b') })
    expect(fake.api.playlist.playItem).toHaveBeenCalledWith('pl', 'b', 'DP-2')
  })

  it('pauses, resumes, skips and stops on every screen it plays on', async () => {
    const playing = setup([state(), state({ screen: 'DP-2' })])
    await act(async () => { await playing.result.current.pauseResume() })
    expect(fake.api.playlist.pause.mock.calls).toEqual([[['DP-1', 'DP-2']]])
    await act(async () => { await playing.result.current.next(); await playing.result.current.previous(); await playing.result.current.stop() })
    expect(fake.api.playlist.next.mock.calls).toEqual([[['DP-1', 'DP-2']]])
    expect(fake.api.playlist.previous.mock.calls).toEqual([[['DP-1', 'DP-2']]])
    expect(fake.api.playlist.stop).toHaveBeenCalledTimes(2)
    const paused = setup([state({ isPlaying: false })])
    await act(async () => { await paused.result.current.pauseResume() })
    expect(fake.api.playlist.resume).toHaveBeenCalledWith(['DP-1'])
  })
})
