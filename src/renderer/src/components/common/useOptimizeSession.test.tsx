// @vitest-environment jsdom
import { act, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_VIDEO_SETTINGS } from '@shared/video-tools'
import { installElectronApi, type FakeElectronApi } from '../../test-utils/electronApi'
import { renderHookWithProviders } from '../../test-utils/render'

const detach = vi.hoisted(() => vi.fn<(id: string, job: Promise<unknown>) => void>())
vi.mock('../../hooks/useBackgroundOptimize', () => ({ detachOptimize: detach }))

const { useOptimizeSession } = await import('./useOptimizeSession')

const info = { codec: 'h264', width: 3840, height: 2160, fps: 60, duration: 100, size: 1000, bitDepth: 8, hasAudio: true }
const probe = { info, screens: [{ name: 'DP-1', width: 1920, height: 1080 }], trim: [], previewUrl: null }
const status = { encoders: [{ encoder: 'libx265', source: 'system' }], ffmpeg: 'system' }

let fake: FakeElectronApi

function arrange(extra: Record<string, unknown> = {}) {
  fake = installElectronApi({
    videoTools: { status, getSettings: DEFAULT_VIDEO_SETTINGS, probe, start: { originalSize: 1000, newSize: 400, skipped: [] }, finish: { ok: true }, ...extra }
  })
}

beforeEach(() => { arrange() })

async function ready(onClose = vi.fn<() => void>()) {
  const view = renderHookWithProviders(() => useOptimizeSession('7', onClose))
  await waitFor(() => { expect(view.result.current.phase).toBe('ready') })
  return { ...view, onClose }
}

describe('loading', () => {
  it('loads the probe and the settings and gets ready', async () => {
    const { result } = await ready()
    expect(result.current.probe).toBe(probe)
    expect(result.current.status).toEqual(status)
    expect(result.current.choices.map((c) => c.label).join()).toContain('DP-1')
    expect(result.current.plan.info).toEqual(info)
  })

  it('lists only the targets that would shrink the video', async () => {
    arrange({ probe: { ...probe, info: { ...info, width: 1280, height: 720 } } })
    const { result } = await ready()
    expect(result.current.choices).toEqual([])
  })

  it('keeps the status when the probe fails, so the download button can show', async () => {
    arrange({ probe: () => Promise.reject(new Error("Error invoking remote method 'video:probe': Error: ffmpeg is missing")), status: { encoders: [], ffmpeg: 'none' } })
    const view = renderHookWithProviders(() => useOptimizeSession('7', () => undefined))
    await waitFor(() => { expect(view.result.current.phase).toBe('error') })
    expect(view.result.current.error).toBe('ffmpeg is missing')
    expect(view.result.current.status).toMatchObject({ ffmpeg: 'none' })
  })

  it('downloads ffmpeg and loads again', async () => {
    arrange({ probe: () => Promise.reject(new Error('no ffmpeg')) })
    const view = renderHookWithProviders(() => useOptimizeSession('7', () => undefined))
    await waitFor(() => { expect(view.result.current.phase).toBe('error') })
    fake.api.videoTools.probe.mockResolvedValue(probe)
    await act(async () => { await view.result.current.download() })
    expect(fake.api.videoTools.download).toHaveBeenCalled()
    await waitFor(() => { expect(view.result.current.phase).toBe('ready') })
    expect(view.result.current.downloading).toBe(false)
  })

  it('keeps what was entered when ffmpeg is downloaded afterwards', async () => {
    const { result } = await ready()
    act(() => { result.current.form.setCutOn(true); result.current.form.setCutParts([{ start: '0:30', end: '1:00' }]) })
    await act(async () => { await result.current.download() })
    expect(result.current.phase).toBe('ready')
    expect(result.current.form.cutParts).toEqual([{ start: '0:30', end: '1:00' }])
  })

  it('shows the error of a failing download', async () => {
    const { result } = await ready()
    fake.api.videoTools.download.mockRejectedValueOnce(new Error("Error invoking remote method 'video:download': Error: offline"))
    await act(async () => { await result.current.download() })
    expect(result.current.error).toBe('offline')
  })

  it('only follows the progress of its own video or ffmpeg', async () => {
    const { result } = await ready()
    act(() => { fake.emit('videoToolsProgress', { itemId: 'other', stage: 'encoding', percentage: 5 }) })
    expect(result.current.progress).toBeNull()
    act(() => { fake.emit('videoToolsProgress', { itemId: '7', stage: 'encoding', percentage: 5 }) })
    expect(result.current.progress?.percentage).toBe(5)
    act(() => { fake.emit('videoToolsProgress', { itemId: 'ffmpeg', stage: 'downloading', percentage: 9 }) })
    expect(result.current.progress?.percentage).toBe(9)
  })
})

describe('running the job', () => {
  it('starts with the chosen options and ends in review', async () => {
    const { result } = await ready()
    await act(async () => { await result.current.runJob() })
    expect(fake.api.videoTools.start).toHaveBeenCalledWith('7', expect.objectContaining({ encoder: 'auto' }))
    expect(result.current.phase).toBe('review')
    expect(result.current.result).toMatchObject({ newSize: 400 })
  })

  it('goes back to ready with the error when the job fails', async () => {
    const { result } = await ready()
    fake.api.videoTools.start.mockRejectedValueOnce(new Error("Error invoking remote method 'video:start': Error: disk full"))
    await act(async () => { await result.current.runJob() })
    expect(result.current.phase).toBe('ready')
    expect(result.current.error).toBe('disk full')
  })

  it('hands a running job to the background and closes', async () => {
    let finish!: (r: unknown) => void
    fake.api.videoTools.start.mockReturnValueOnce(new Promise((r) => { finish = r }))
    const { result, onClose } = await ready()
    let run!: Promise<void>
    act(() => { run = result.current.runJob() })
    await waitFor(() => { expect(result.current.phase).toBe('running') })
    act(() => { result.current.toBackground() })
    expect(detach).toHaveBeenCalledWith('7', expect.any(Promise))
    expect(onClose).toHaveBeenCalled()
    await act(async () => { finish({ originalSize: 1, newSize: 1, skipped: [] }); await run })
    expect(result.current.result).toBeNull()
  })

  it('closing while it runs moves it to the background, otherwise just closes', async () => {
    let finish!: (r: unknown) => void
    fake.api.videoTools.start.mockReturnValueOnce(new Promise((r) => { finish = r }))
    const { result, onClose } = await ready()
    act(() => { result.current.close() })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(detach).not.toHaveBeenCalled()
    let run!: Promise<void>
    act(() => { run = result.current.runJob() })
    await waitFor(() => { expect(result.current.phase).toBe('running') })
    act(() => { result.current.close() })
    expect(detach).toHaveBeenCalled()
    await act(async () => { finish({ originalSize: 1, newSize: 1, skipped: [] }); await run })
  })
})

describe('deciding about the result', () => {
  async function reviewed() {
    const view = await ready()
    await act(async () => { await view.result.current.runJob() })
    return view
  }

  it('keeps the result, refreshes the library and closes', async () => {
    const { result, onClose, client } = await reviewed()
    const spy = vi.spyOn(client, 'invalidateQueries')
    await act(async () => { await result.current.finish(true) })
    expect(fake.api.videoTools.finish).toHaveBeenCalledWith('7', true)
    expect(spy).toHaveBeenCalledWith({ queryKey: ['library'] })
    expect(onClose).toHaveBeenCalled()
  })

  it('discards without refreshing', async () => {
    const { result, client } = await reviewed()
    const spy = vi.spyOn(client, 'invalidateQueries')
    await act(async () => { await result.current.finish(false) })
    expect(spy).not.toHaveBeenCalled()
  })

  it('shows an error and stays open when finishing fails', async () => {
    const { result, onClose } = await reviewed()
    fake.api.videoTools.finish.mockRejectedValueOnce(new Error("Error invoking remote method 'video:finish': Error: in use"))
    await act(async () => { await result.current.finish(true) })
    expect(result.current.error).toBe('in use')
    expect(result.current.finishing).toBe(false)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('discards a result nobody decided on when the dialog goes away', async () => {
    const { unmount } = await reviewed()
    unmount()
    await waitFor(() => { expect(fake.api.videoTools.finish).toHaveBeenCalledWith('7', false) })
  })

  it('cancels a running job when the dialog goes away', async () => {
    fake.api.videoTools.start.mockReturnValueOnce(new Promise(() => undefined))
    const { result, unmount } = await ready()
    act(() => { void result.current.runJob() })
    await waitFor(() => { expect(result.current.phase).toBe('running') })
    unmount()
    await waitFor(() => { expect(fake.api.videoTools.cancel).toHaveBeenCalled() })
    await waitFor(() => { expect(fake.api.videoTools.finish).toHaveBeenCalledWith('7', false) })
  })
})
