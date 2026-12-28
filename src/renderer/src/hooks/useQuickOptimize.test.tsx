// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { installElectronApi, type FakeElectronApi } from '../test-utils/electronApi'

let fake: FakeElectronApi
let mod: typeof import('./useQuickOptimize')

const report = (extra: Record<string, unknown> = {}) => ({ lines: [{ id: '1', title: 'T', kind: 'skipped', text: 'why' }], optimized: 2, savedBytes: 3 * 1024 * 1024, originalsKept: false, ...extra })

beforeEach(async () => {
  vi.resetModules()
  mod = await import('./useQuickOptimize')
})

function latest() {
  return renderHook(() => mod.useQuickOptimize())
}

describe('runQuickOptimize', () => {
  it('runs the videos, follows the progress and reports the result', async () => {
    let finish!: (r: unknown) => void
    fake = installElectronApi({ videoTools: { getSettings: { trimMode: 'never' }, quick: () => new Promise((r) => { finish = r }) } })
    const view = latest()
    const done = vi.fn<() => void>()
    let run!: Promise<void>
    await act(async () => { run = mod.runQuickOptimize(['1', '2'], done); await Promise.resolve() })
    await vi.waitFor(() => { expect(view.result.current.running).toBe(true) })
    act(() => { fake.emit('videoToolsQuick', { done: 0, total: 2, id: '1', title: 'T' }) })
    expect(view.result.current.progress?.id).toBe('1')
    act(() => { fake.emit('videoToolsProgress', { itemId: 'other', stage: 'encoding', percentage: 90 }) })
    expect(view.result.current.percent).toBe(0)
    act(() => { fake.emit('videoToolsProgress', { itemId: '1', stage: 'encoding', percentage: 40 }) })
    expect(view.result.current.percent).toBe(40)
    await act(async () => { finish(report()); await run })
    expect(view.result.current).toMatchObject({ running: false, progress: null, percent: 0 })
    expect(view.result.current.summary).toContain('2')
    expect(view.result.current.lines).toHaveLength(1)
    expect(done).toHaveBeenCalled()
  })

  it('says the originals were kept, and has no summary when nothing was optimized', async () => {
    fake = installElectronApi({ videoTools: { getSettings: { trimMode: 'never' }, quick: report({ originalsKept: true }) } })
    const view = latest()
    await act(async () => { await mod.runQuickOptimize(['1'], () => undefined) })
    const kept = view.result.current.summary
    fake = installElectronApi({ videoTools: { getSettings: { trimMode: 'never' }, quick: report() } })
    await act(async () => { await mod.runQuickOptimize(['1'], () => undefined) })
    expect(view.result.current.summary).not.toBe(kept)
    fake = installElectronApi({ videoTools: { getSettings: { trimMode: 'never' }, quick: report({ optimized: 0 }) } })
    await act(async () => { await mod.runQuickOptimize(['1'], () => undefined) })
    expect(view.result.current.summary).toBeNull()
  })

  it('shows an error and still calls the done callback', async () => {
    fake = installElectronApi({ videoTools: { getSettings: { trimMode: 'never' }, quick: () => Promise.reject(new Error("Error invoking remote method 'video:quick': Error: ffmpeg missing")) } })
    const view = latest()
    const done = vi.fn<() => void>()
    await act(async () => { await mod.runQuickOptimize(['1'], done) })
    expect(view.result.current.error).toBe('ffmpeg missing')
    expect(done).toHaveBeenCalled()
    act(() => { mod.dismissQuickOptimize() })
    expect(view.result.current.error).toBeNull()
  })

  it('shows an error from the preparation without starting', async () => {
    fake = installElectronApi({ videoTools: { getSettings: () => Promise.reject(new Error("Error invoking remote method 'video:settings': Error: no settings")) } })
    const view = latest()
    await act(async () => { await mod.runQuickOptimize(['1'], () => undefined) })
    expect(view.result.current.error).toBe('no settings')
    expect(fake.api.videoTools.quick).not.toHaveBeenCalled()
  })

  it('does nothing without videos', async () => {
    fake = installElectronApi()
    await act(async () => { await mod.runQuickOptimize([], () => undefined) })
    expect(fake.api.videoTools.getSettings).not.toHaveBeenCalled()
  })

  it('asks about the detected trims and passes the answer on', async () => {
    fake = installElectronApi({ videoTools: { getSettings: { trimMode: 'ask' }, quickTrims: [{ id: '1', title: 'T', start: 1, end: 5 }], quick: report({ optimized: 0 }) } })
    const view = latest()
    let run!: Promise<void>
    await act(async () => { run = mod.runQuickOptimize(['1'], () => undefined) })
    await vi.waitFor(() => { expect(view.result.current.question).toHaveLength(1) })
    await act(async () => { mod.answerQuickTrim('trim'); await run })
    expect(fake.api.videoTools.quick).toHaveBeenCalledWith(['1'], true)
    expect(view.result.current.question).toBeNull()
  })

  it('stops on a cancel answer and does not ask in automatic mode', async () => {
    fake = installElectronApi({ videoTools: { getSettings: { trimMode: 'ask' }, quickTrims: [{ id: '1' }], quick: report({ optimized: 0 }) } })
    const view = latest()
    let run!: Promise<void>
    await act(async () => { run = mod.runQuickOptimize(['1'], () => undefined) })
    await vi.waitFor(() => { expect(view.result.current.question).not.toBeNull() })
    await act(async () => { mod.answerQuickTrim('cancel'); await run })
    expect(fake.api.videoTools.quick).not.toHaveBeenCalled()

    fake = installElectronApi({ videoTools: { getSettings: { trimMode: 'auto' }, quickTrims: [{ id: '1' }], quick: report({ optimized: 0 }) } })
    await act(async () => { await mod.runQuickOptimize(['1'], () => undefined) })
    expect(fake.api.videoTools.quick).toHaveBeenCalledWith(['1'], true)
  })

  it('exposes whether a run is going', async () => {
    let finish!: (r: unknown) => void
    fake = installElectronApi({ videoTools: { getSettings: { trimMode: 'never' }, quick: () => new Promise((r) => { finish = r }) } })
    const running = renderHook(() => mod.useQuickOptimizeRunning())
    expect(running.result.current).toBe(false)
    let run!: Promise<void>
    await act(async () => { run = mod.runQuickOptimize(['1'], () => undefined); await Promise.resolve() })
    await vi.waitFor(() => { expect(running.result.current).toBe(true) })
    await act(async () => { finish(report()); await run })
    expect(running.result.current).toBe(false)
  })
})
