// @vitest-environment jsdom
import { act, waitFor } from '@testing-library/react'
import type { MouseEvent } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { WallpaperMeta } from '@shared/types'
import { installElectronApi, type FakeElectronApi } from '../../test-utils/electronApi'
import { renderHookWithProviders } from '../../test-utils/render'
import { useWallpaperCard } from './useWallpaperCard'

let fake: FakeElectronApi

const wp = (extra: Partial<WallpaperMeta> = {}) => ({ id: '1', title: 'T', type: 'scene', source: 'workshop', tags: [], localPath: '/lib/1', ...extra }) as WallpaperMeta
const click = { stopPropagation: vi.fn<() => void>() } as unknown as MouseEvent

function setup(wallpaper = wp(), playlist: { id: string | null; inIt: boolean } = { id: 'pl', inIt: false }) {
  return renderHookWithProviders(({ w }: { w: WallpaperMeta }) => useWallpaperCard({ wallpaper: w, currentPlaylistId: playlist.id, isInCurrentPlaylist: playlist.inIt }), { initialProps: { w: wallpaper } })
}

beforeEach(() => {
  fake = installElectronApi({ wallpaper: { getTargets: ['*'], refresh: [] }, library: { update: undefined } })
})

describe('download progress', () => {
  it('follows only its own download and clears when it ends', async () => {
    const { result, rerender } = setup(wp({ downloading: true }))
    await waitFor(() => { expect(fake.api.on.downloadProgress).toHaveBeenCalled() })
    act(() => { fake.emit('downloadProgress', { itemId: 'other', status: 'downloading', percentage: 9 }) })
    expect(result.current.downloadPercentage).toBeNull()
    act(() => { fake.emit('downloadProgress', { itemId: '1', status: 'downloading', percentage: 33 }) })
    expect(result.current.downloadPercentage).toBe(33)
    act(() => { fake.emit('downloadProgress', { itemId: '1', status: 'completed', percentage: 100 }) })
    expect(result.current.downloadPercentage).toBeNull()
    rerender({ w: wp({ downloading: false }) })
  })

  it('does not listen when the wallpaper is not downloading', () => {
    setup(wp())
    expect(fake.api.on.downloadProgress).not.toHaveBeenCalled()
  })
})

describe('redownload', () => {
  it('redownloads and refreshes the library', async () => {
    const { result, client } = setup()
    const spy = vi.spyOn(client, 'invalidateQueries')
    await act(async () => { await result.current.handleRedownload(click) })
    expect(fake.api.steam.redownload).toHaveBeenCalledWith('1')
    expect(spy).toHaveBeenCalledWith({ queryKey: ['library'] })
    expect(result.current.isRedownloading).toBe(false)
  })

  it('shows the error of a failed redownload', async () => {
    fake.api.steam.redownload.mockRejectedValueOnce(new Error("Error invoking remote method 'steam:redownload': Error: steam is off"))
    const { result } = setup()
    await act(async () => { await result.current.handleRedownload(click) })
    expect(result.current.error).toBe('steam is off')
  })
})

describe('apply and open', () => {
  it('applies the wallpaper', async () => {
    const { result } = setup()
    await act(async () => { await result.current.handleApply() })
    expect(fake.api.wallpaper.apply).toHaveBeenCalledWith({ wallpaperId: '1', screen: undefined })
    expect(result.current.isApplying).toBe(false)
  })

  it('shows an apply error on the card', async () => {
    fake.api.wallpaper.apply.mockRejectedValueOnce(new Error('no engine'))
    const { result } = setup()
    await act(async () => { await result.current.handleApply() })
    expect(result.current.error).toBe('no engine')
  })

  it('opens the folder, when there is one', async () => {
    const { result } = setup()
    await act(async () => { await result.current.handleOpenLocally() })
    expect(fake.api.shell.openPath).toHaveBeenCalledWith('/lib/1')
    const none = setup(wp({ localPath: undefined }))
    await act(async () => { await none.result.current.handleOpenLocally() })
    expect(fake.api.shell.openPath).toHaveBeenCalledTimes(1)
  })
})

describe('the fps field', () => {
  it('starts with the saved value and saves a change on blur', () => {
    const { result } = setup(wp({ fpsOverride: 30 }))
    expect(result.current.fpsInput).toBe('30')
    act(() => { result.current.setFpsInput('45') })
    act(() => { result.current.handleFpsBlur() })
    expect(fake.api.library.update).toHaveBeenCalledWith('1', { fpsOverride: 45 })
  })

  it('takes the limit to the running engine, up to what the sidebar allows', async () => {
    const { result } = setup(wp({ fpsOverride: 30 }))
    act(() => { result.current.setFpsInput('1000') })
    act(() => { result.current.handleFpsBlur() })
    await waitFor(() => { expect(fake.api.wallpaper.refresh).toHaveBeenCalledWith('1', { fpsOverride: 240 }) })
    expect(result.current.fpsInput).toBe('240')
  })

  it('keeps the limit when the field holds something that is no number', () => {
    const { result } = setup(wp({ fpsOverride: 30 }))
    act(() => { result.current.setFpsInput('') })
    act(() => { result.current.handleFpsBlur(true) })
    expect(fake.api.library.update).not.toHaveBeenCalled()
    expect(result.current.fpsInput).toBe('30')
  })

  it('clears the override with an empty field', () => {
    const { result } = setup(wp({ fpsOverride: 30 }))
    act(() => { result.current.setFpsInput('  ') })
    act(() => { result.current.handleFpsBlur() })
    expect(fake.api.library.update).toHaveBeenCalledWith('1', { fpsOverride: undefined })
  })

  it('refreshes the library after a change and follows one made elsewhere', async () => {
    const { result, client, rerender } = setup(wp())
    const spy = vi.spyOn(client, 'invalidateQueries')
    act(() => { result.current.setFpsInput('45') })
    act(() => { result.current.handleFpsBlur() })
    await waitFor(() => { expect(spy).toHaveBeenCalledWith({ queryKey: ['library'] }) })
    rerender({ w: wp({ fpsOverride: 45 }) })
    expect(result.current.fpsInput).toBe('45')
    rerender({ w: wp({ fpsOverride: 24 }) })
    expect(result.current.fpsInput).toBe('24')
    rerender({ w: wp() })
    expect(result.current.fpsInput).toBe('')
  })

  it('ignores nonsense and values that did not change', () => {
    const { result } = setup(wp({ fpsOverride: 30 }))
    act(() => { result.current.setFpsInput('abc') })
    act(() => { result.current.handleFpsBlur() })
    act(() => { result.current.setFpsInput('0') })
    act(() => { result.current.handleFpsBlur() })
    act(() => { result.current.setFpsInput('30') })
    act(() => { result.current.handleFpsBlur() })
    expect(fake.api.library.update).not.toHaveBeenCalled()
  })
})

describe('the playlist', () => {
  it('adds the wallpaper to the open playlist', async () => {
    const { result, client } = setup()
    const spy = vi.spyOn(client, 'invalidateQueries')
    await act(async () => { await result.current.handleAddToPlaylist() })
    expect(fake.api.playlist.addItems).toHaveBeenCalledWith('pl', ['1'])
    expect(spy).toHaveBeenCalledWith({ queryKey: ['playlists'] })
  })

  it('does nothing without a playlist or when it is already in it', async () => {
    const none = setup(wp(), { id: null, inIt: false })
    await act(async () => { await none.result.current.handleAddToPlaylist() })
    const there = setup(wp(), { id: 'pl', inIt: true })
    await act(async () => { await there.result.current.handleAddToPlaylist() })
    expect(fake.api.playlist.addItems).not.toHaveBeenCalled()
  })

  it('shows the error when adding fails', async () => {
    fake.api.playlist.addItems.mockRejectedValueOnce(new Error("Error invoking remote method 'playlist:add-items': Error: gone"))
    const { result } = setup()
    await act(async () => { await result.current.handleAddToPlaylist() })
    expect(result.current.error).toBe('gone')
  })
})

describe('unsubscribing', () => {
  it('asks twice: first click confirms, second unsubscribes', async () => {
    const { result } = setup()
    await act(async () => { await result.current.handleUnsubscribeClick(click) })
    expect(result.current.unsubState).toBe('confirm')
    expect(fake.api.steam.unsubscribe).not.toHaveBeenCalled()
    let answer = (): void => {}
    fake.api.steam.unsubscribe.mockReturnValueOnce(new Promise((resolve) => { answer = () => { resolve({ ok: true }) } }))
    let unsubscribing = Promise.resolve()
    act(() => { unsubscribing = result.current.handleUnsubscribeClick(click) })
    expect(result.current.unsubState).toBe('pending')
    await act(async () => { answer(); await unsubscribing })
    expect(fake.api.steam.unsubscribe).toHaveBeenCalledWith('1')
    expect(result.current.unsubState).toBe('idle')
  })

  it('goes back to idle with the error when it fails', async () => {
    fake.api.steam.unsubscribe.mockRejectedValueOnce(new Error("Error invoking remote method 'steam:unsubscribe': Error: locked"))
    const { result } = setup()
    await act(async () => { await result.current.handleUnsubscribeClick(click) })
    await act(async () => { await result.current.handleUnsubscribeClick(click) })
    expect(result.current.error).toBe('locked')
    expect(result.current.unsubState).toBe('idle')
  })

  it('deletes an own folder from disk instead, and shows why it was refused', async () => {
    fake.api.library.deleteLocal.mockResolvedValueOnce({ removed: 0, failed: [{ id: 'mine', title: 'Mine', reason: 'on a screen' }] })
    const { result } = setup(wp({ id: 'mine', source: 'local' }))
    await act(async () => { await result.current.handleUnsubscribeClick(click) })
    await act(async () => { await result.current.handleUnsubscribeClick(click) })
    expect(fake.api.library.deleteLocal).toHaveBeenCalledWith(['mine'])
    expect(fake.api.steam.unsubscribe).not.toHaveBeenCalled()
    expect(result.current.error).toBe('on a screen')
  })
})
