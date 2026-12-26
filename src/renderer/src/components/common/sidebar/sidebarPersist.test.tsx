// @vitest-environment jsdom
import { act, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installElectronApi, type FakeElectronApi } from '../../../test-utils/electronApi'
import { renderHookWithProviders } from '../../../test-utils/render'
import { useSidebarPersist } from './sidebarPersist'

let fake: FakeElectronApi

type Input = Parameters<typeof useSidebarPersist>[0]
type Shown = { screen: string; split?: boolean; span?: string[]; wallpaperId?: string }
function setup(extra: Partial<Input> & { assignments?: Shown[] } = {}) {
  const { assignments = [{ screen: 'DP-1' }], ...input } = extra
  fake.api.wallpaper.getAssignments.mockResolvedValue(assignments.map((a) => ({ wallpaperId: '1', split: false, span: null, ...a })))
  return renderHookWithProviders(() => useSidebarPersist({ id: '1', localPath: '/lib/1', isActive: true, ...input }))
}

beforeEach(() => {
  fake = installElectronApi({ library: { update: { id: '1', title: 'T' } }, lwe: { hotswapSettings: { ok: true } } })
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
  it('only saves when the wallpaper is not showing', async () => {
    const { result } = setup({ isActive: false })
    await act(async () => { await result.current.persistAndMaybeRelaunch({ zoom: 2 }) })
    expect(fake.api.lwe.hotswapSettings).not.toHaveBeenCalled()
    expect(fake.api.wallpaper.apply).not.toHaveBeenCalled()
  })

  it('pushes a live change to the running engine and keeps it running', async () => {
    const { result } = setup()
    await act(async () => { await result.current.persistAndMaybeRelaunch({ zoom: 2 }) })
    expect(fake.api.lwe.hotswapSettings).toHaveBeenCalledWith(expect.anything(), '/lib/1', undefined)
    expect(fake.api.wallpaper.apply).not.toHaveBeenCalled()
  })

  it('sends a new or cleared FPS limit to the running engine', async () => {
    const { result } = setup()
    await act(async () => { await result.current.persistAndMaybeRelaunch({ fpsOverride: 24 }) })
    await act(async () => { await result.current.persistAndMaybeRelaunch({ fpsOverride: undefined }) })
    expect(fake.api.lwe.hotswapSettings.mock.calls.map((c) => c.slice(1))).toEqual([['/lib/1', '1'], ['/lib/1', '1']])
    expect(fake.api.wallpaper.apply).not.toHaveBeenCalled()
  })

  it('shows the wallpaper again when the engine could not take the change', async () => {
    fake.api.lwe.hotswapSettings.mockResolvedValue({ ok: false })
    const { result } = setup({ assignments: [{ screen: 'DP-1' }, { screen: 'DP-2' }] })
    await act(async () => { await result.current.persistAndMaybeRelaunch({ zoom: 2 }) })
    expect(fake.api.wallpaper.apply.mock.calls.map((c) => c[0])).toEqual([{ wallpaperId: '1', screen: 'DP-1' }, { wallpaperId: '1', screen: 'DP-2' }])
  })

  it('relaunches without trying a hotswap for a change the engine cannot take', async () => {
    const { result } = setup()
    await act(async () => { await result.current.persistAndMaybeRelaunch({ customArgs: '--x' }) })
    expect(fake.api.lwe.hotswapSettings).not.toHaveBeenCalled()
    expect(fake.api.wallpaper.apply).toHaveBeenCalled()
  })

  it('shows a span once, from its first screen', async () => {
    const { result } = setup({ assignments: [{ screen: 'A', span: ['A', 'B'] }, { screen: 'B', span: ['A', 'B'] }] })
    await act(async () => { await result.current.persistAndMaybeRelaunch({ customArgs: '--x' }) })
    expect(fake.api.wallpaper.showSpan).toHaveBeenCalledTimes(1)
    expect(fake.api.wallpaper.showSpan).toHaveBeenCalledWith('1', ['A', 'B'])
  })

  it('leaves a split screen alone unless the change reaches it', async () => {
    const { result } = setup({ assignments: [{ screen: 'A', split: true }] })
    await act(async () => { await result.current.persistAndMaybeRelaunch({ customArgs: '--x' }) })
    expect(fake.api.wallpaper.showSplit).not.toHaveBeenCalled()
    expect(fake.api.wallpaper.apply).not.toHaveBeenCalled()
  })

  it('leaves alone a screen that shows another wallpaper by the time the hotswap failed', async () => {
    fake.api.lwe.hotswapSettings.mockResolvedValue({ ok: false })
    const { result } = setup({ assignments: [{ screen: 'DP-1' }, { screen: 'DP-2', wallpaperId: '2' }] })
    await act(async () => { await result.current.persistAndMaybeRelaunch({ zoom: 2 }) })
    expect(fake.api.wallpaper.apply.mock.calls.map((c) => c[0])).toEqual([{ wallpaperId: '1', screen: 'DP-1' }])
  })

  it('shows the error of a failed reapply as a warning and carries on', async () => {
    fake.api.wallpaper.apply.mockRejectedValueOnce(new Error('engine crashed'))
    const { result } = setup({ assignments: [{ screen: 'DP-1' }, { screen: 'DP-2' }] })
    await act(async () => { await result.current.persistAndMaybeRelaunch({ customArgs: '--x' }) })
    await waitFor(() => { expect(document.body.textContent).toContain('engine crashed') })
    expect(fake.api.wallpaper.apply).toHaveBeenCalledTimes(2)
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
