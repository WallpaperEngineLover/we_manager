// @vitest-environment jsdom
import { act, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installElectronApi, type FakeElectronApi } from '../../../test-utils/electronApi'
import { renderHookWithProviders } from '../../../test-utils/render'
import { useSidebarPersist } from './sidebarPersist'

let fake: FakeElectronApi

type Input = Parameters<typeof useSidebarPersist>[0]
function setup(input: Partial<Input> = {}) {
  return renderHookWithProviders(() => useSidebarPersist({ id: '1', localPath: '/lib/1', isActive: true, ...input }))
}

beforeEach(() => {
  fake = installElectronApi({ library: { update: { id: '1', title: 'T' } }, lwe: { hotswapSettings: { ok: true } }, wallpaper: { refresh: [] } })
})
afterEach(() => { vi.useRealTimers() })

describe('persistOnly', () => {
  it('saves, caches the updated wallpaper and refreshes the library', async () => {
    const { result, client } = setup()
    const spy = vi.spyOn(client, 'invalidateQueries')
    await act(async () => { await result.current.persistOnly({ zoom: 2 }) })
    expect(fake.api.library.update).toHaveBeenCalledWith('1', { zoom: 2 })
    expect(client.getQueryData(['library', 'item', '1'])).toEqual({ id: '1', title: 'T' })
    expect(spy).toHaveBeenCalledWith({ queryKey: ['library'] })
  })
})

describe('persistAndMaybeRelaunch', () => {
  it('saves first, then lets the main process bring the change to the screens', async () => {
    const { result } = setup()
    await act(async () => { await result.current.persistAndMaybeRelaunch({ zoom: 2 }) })
    expect(fake.api.wallpaper.refresh).toHaveBeenCalledWith('1', { zoom: 2 })
    expect(fake.api.library.update.mock.invocationCallOrder[0]).toBeLessThan(fake.api.wallpaper.refresh.mock.invocationCallOrder[0])
  })

  it('shows a save that failed and leaves the engine alone', async () => {
    fake.api.library.update.mockRejectedValueOnce(new Error("Error invoking remote method 'library:update': Error: disk full"))
    const { result } = setup()
    await act(async () => { await result.current.persistAndMaybeRelaunch({ zoom: 2 }) })
    expect(document.body.textContent).toContain('disk full')
    expect(document.body.textContent).not.toContain('invoking')
    expect(fake.api.wallpaper.refresh).not.toHaveBeenCalled()
  })

  it('shows what went wrong as a warning', async () => {
    fake.api.wallpaper.refresh.mockResolvedValue(['engine crashed'])
    const { result } = setup()
    await act(async () => { await result.current.persistAndMaybeRelaunch({ customArgs: '--x' }) })
    await waitFor(() => { expect(document.body.textContent).toContain('engine crashed') })
  })
})

describe('previewLive', () => {
  it('pushes only the last value of a drag, after a short pause', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { result } = setup()
    act(() => { result.current.previewLive({ zoom: 1.1 }); result.current.previewLive({ zoom: 1.2 }); result.current.previewLive({ zoom: 1.3 }) })
    expect(fake.api.lwe.hotswapSettings).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(100) })
    expect(fake.api.lwe.hotswapSettings).toHaveBeenCalledTimes(1)
    expect(fake.api.lwe.hotswapSettings).toHaveBeenCalledWith({ zoom: 1.3 }, '/lib/1')
  })

  it('does nothing when the wallpaper is not showing', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { result } = setup({ isActive: false })
    act(() => { result.current.previewLive({ zoom: 2 }) })
    await act(async () => { await vi.advanceTimersByTimeAsync(200) })
    expect(fake.api.lwe.hotswapSettings).not.toHaveBeenCalled()
  })
})
