// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { installElectronApi, type FakeElectronApi } from '../test-utils/electronApi'

let fake: FakeElectronApi
let mod: typeof import('./useBackgroundOptimize')

beforeEach(async () => {
  vi.resetModules()
  mod = await import('./useBackgroundOptimize')
  fake = installElectronApi()
})

const result = { originalSize: 100, newSize: 40, skipped: [] }

describe('background optimize', () => {
  it('follows a job handed over by the dialog until it is ready for review', async () => {
    const view = renderHook(() => mod.useBackgroundOptimize())
    let finish!: (r: typeof result) => void
    act(() => { mod.detachOptimize('7', new Promise((r) => { finish = r })) })
    expect(view.result.current).toMatchObject({ id: '7', phase: 'running' })
    act(() => { fake.emit('videoToolsProgress', { itemId: '7', stage: 'encoding', percentage: 30 }) })
    expect(view.result.current.percent).toBe(30)
    act(() => { fake.emit('videoToolsProgress', { itemId: '8', stage: 'encoding', percentage: 99 }) })
    expect(view.result.current.percent).toBe(30)
    await act(async () => { finish(result); await Promise.resolve() })
    expect(view.result.current).toMatchObject({ phase: 'review', result })
  })

  it('shows the error of a failed job', async () => {
    const view = renderHook(() => mod.useBackgroundOptimize())
    await act(async () => { mod.detachOptimize('7', Promise.reject(new Error("Error invoking remote method 'video:start': Error: boom"))); await Promise.resolve() })
    await vi.waitFor(() => { expect(view.result.current.error).toBe('boom') })
    expect(view.result.current.phase).toBeNull()
    act(() => { mod.dismissBackgroundError() })
    expect(view.result.current.error).toBeNull()
  })

  it('goes back to idle quietly after a cancel', async () => {
    const view = renderHook(() => mod.useBackgroundOptimize())
    let fail!: (e: Error) => void
    act(() => { mod.detachOptimize('7', new Promise((_, rej) => { fail = rej })) })
    act(() => { mod.cancelBackgroundOptimize() })
    expect(fake.api.videoTools.cancel).toHaveBeenCalled()
    await act(async () => { fail(new Error('cancelled')); await Promise.resolve() })
    await vi.waitFor(() => { expect(view.result.current.id).toBeNull() })
    expect(view.result.current.error).toBeNull()
  })

  it('keeps the result, then applies it and calls back', async () => {
    const view = renderHook(() => mod.useBackgroundOptimize())
    await act(async () => { mod.detachOptimize('7', Promise.resolve(result)); await Promise.resolve() })
    const done = vi.fn<() => void>()
    await act(async () => { await mod.finishBackgroundOptimize(true, done) })
    expect(fake.api.videoTools.finish).toHaveBeenCalledWith('7', true)
    expect(done).toHaveBeenCalled()
    expect(view.result.current.id).toBeNull()
  })

  it('discards without calling back, and reports a failure to finish', async () => {
    const view = renderHook(() => mod.useBackgroundOptimize())
    await act(async () => { mod.detachOptimize('7', Promise.resolve(result)); await Promise.resolve() })
    const done = vi.fn<() => void>()
    fake.api.videoTools.finish.mockRejectedValueOnce(new Error('in use'))
    await act(async () => { await mod.finishBackgroundOptimize(false, done) })
    expect(view.result.current).toMatchObject({ finishing: false, error: 'in use' })
    await act(async () => { await mod.finishBackgroundOptimize(false, done) })
    expect(done).not.toHaveBeenCalled()
  })

  it('does nothing without a job', async () => {
    await act(async () => { await mod.finishBackgroundOptimize(true, () => undefined) })
    expect(fake.api.videoTools.finish).not.toHaveBeenCalled()
  })
})
