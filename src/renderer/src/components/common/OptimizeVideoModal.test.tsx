// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_VIDEO_SETTINGS } from '@shared/video-tools'
import { installElectronApi, type FakeElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import { formatFileSize } from '../../utils/format'
import { t } from '../../i18n'

vi.mock('../../hooks/useBackgroundOptimize', () => ({ detachOptimize: vi.fn<() => void>() }))

const { OptimizeVideoHost, openOptimizeVideo } = await import('./OptimizeVideoModal')

let fake: FakeElectronApi

const info = { codec: 'h264', width: 3840, height: 2160, fps: 60, duration: 100, size: 5 * 1024 * 1024, bitDepth: 8, hasAudio: true }
const probe = { info, screens: [{ name: 'DP-1', width: 1920, height: 1080 }], trim: [], previewUrl: null }
const status = { encoders: [{ encoder: 'libx265', source: 'system' }], wrong: [], canDownload: true, downloaded: false }

function arrange(extra: Record<string, unknown> = {}) {
  fake = installElectronApi({
    videoTools: { status, getSettings: DEFAULT_VIDEO_SETTINGS, probe, start: { originalSize: 1000, newSize: 400, skipped: [] }, finish: { ok: true }, ...extra }
  })
}

async function openDialog() {
  const view = renderWithProviders(<OptimizeVideoHost />)
  expect(view.container.textContent).toBe('')
  act(() => { openOptimizeVideo('7') })
  await screen.findByText(t('optimize.title'))
  return view
}

beforeEach(() => { arrange() })

describe('the optimize dialog', () => {
  it('shows the video details and the options once loaded', async () => {
    await openDialog()
    await screen.findByText(t('optimize.start'))
    expect(document.body.textContent).toContain('H264')
    expect(document.body.textContent).toContain(t('optimize.downscale'))
    expect(document.body.textContent).toContain(t('optimize.removeAudio'))
  })

  it('cannot start while there is nothing to do', async () => {
    arrange({ probe: { ...probe, info: { ...info, codec: 'hevc' } } })
    await openDialog()
    const start = (await screen.findByText(t('optimize.start'))) as HTMLButtonElement
    expect(start.disabled).toBe(true)
  })

  it('runs the job and ends in a review where the result can be kept', async () => {
    await openDialog()
    fireEvent.click(await screen.findByText(t('optimize.start')))
    await screen.findByText(t('optimize.keep'))
    expect(fake.api.videoTools.start).toHaveBeenCalledWith('7', expect.objectContaining({ encoder: 'auto' }))
    expect(document.body.textContent).toContain(t('optimize.smaller', { size: formatFileSize(600) ?? '', percent: 60 }))
    fireEvent.click(screen.getByText(t('optimize.keep')))
    await waitFor(() => { expect(fake.api.videoTools.finish).toHaveBeenCalledWith('7', true) })
    await waitFor(() => { expect(screen.queryByText(t('optimize.title'))).toBeNull() })
  })

  it('warns when the result is bigger and makes discarding the main choice', async () => {
    arrange({ start: { originalSize: 1000, newSize: 1500, skipped: [] } })
    await openDialog()
    fireEvent.click(await screen.findByText(t('optimize.start')))
    await screen.findByText(t('optimize.keepAnyway'))
    fireEvent.click(screen.getByText(t('optimize.discard')))
    await waitFor(() => { expect(fake.api.videoTools.finish).toHaveBeenCalledWith('7', false) })
  })

  it('can be cancelled while it runs', async () => {
    arrange({ start: () => new Promise(() => undefined) })
    await openDialog()
    fireEvent.click(await screen.findByText(t('optimize.start')))
    await screen.findByText(t('optimize.background'))
    fireEvent.click(screen.getAllByText(t('common.cancel'))[0])
    expect(fake.api.videoTools.cancel).toHaveBeenCalled()
  })

  it('shows the progress of the encode', async () => {
    arrange({ start: () => new Promise(() => undefined) })
    await openDialog()
    fireEvent.click(await screen.findByText(t('optimize.start')))
    await screen.findByText(t('optimize.background'))
    act(() => { fake.emit('videoToolsProgress', { itemId: '7', stage: 'encoding', percentage: 37 }) })
    expect(document.body.textContent).toContain(t('optimize.encoding', { percent: 37 }))
  })

  it('offers to download ffmpeg when the probe fails because it is missing', async () => {
    arrange({ probe: () => Promise.reject(new Error('ffprobe not found')), status: { encoders: [], wrong: [], canDownload: true, downloaded: false } })
    await openDialog()
    await waitFor(() => { expect(document.body.textContent).toContain('ffprobe not found') })
    fake.api.videoTools.probe.mockResolvedValue(probe)
    fireEvent.click(screen.getByText(t('optimize.download')))
    await waitFor(() => { expect(fake.api.videoTools.download).toHaveBeenCalled() })
    expect(await screen.findByText(t('optimize.start'))).toBeTruthy()
  })

  it('warns about an encoder that draws a wrong picture and offers the downloaded build', async () => {
    arrange({ status: { encoders: status.encoders, wrong: [{ encoder: 'hevc_vaapi', source: 'system' }], canDownload: true, downloaded: false } })
    await openDialog()
    expect(await screen.findByText(t('optimize.tryDownloaded'))).toBeTruthy()
    expect(document.body.textContent).toContain(t('optimize.wrongEncoderHint'))
  })

  it('says so when there is no encoder at all', async () => {
    arrange({ status: { encoders: [], wrong: [], canDownload: false, downloaded: false } })
    await openDialog()
    expect(await screen.findByText(t('optimize.noEncoder'))).toBeTruthy()
  })

  it('closes with the close button and discards nothing it has not started', async () => {
    await openDialog()
    fireEvent.click(await screen.findByText(t('common.close')))
    await waitFor(() => { expect(screen.queryByText(t('optimize.title'))).toBeNull() })
  })
})
