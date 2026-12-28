// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { installElectronApi, type FakeElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import { t } from '../../i18n'
import DiagnosticsSettings from './DiagnosticsSettings'
import SubscribeFromListSettings from './SubscribeFromListSettings'
import VideoToolsSettings from './VideoToolsSettings'

let fake: FakeElectronApi
let finish: (value?: unknown) => void
let fail: (err: Error) => void

const later = () => new Promise((resolve, reject) => {
  finish = resolve
  fail = reject
})
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })

beforeEach(() => {
  fake = installElectronApi({
    videoTools: { status: { encoders: [], wrong: [], downloaded: false, canDownload: true }, download: later },
    diagnostics: { collect: later },
    library: { getAll: [] },
    wallpaper: { getTargets: ['*'] }
  })
})

describe('work that goes on while another page is open', () => {
  it('still shows the ffmpeg download, and that it is there in the end', async () => {
    const first = renderWithProviders(<VideoToolsSettings />)
    fireEvent.click(await screen.findByRole('button', { name: t('optimize.download') }))
    first.unmount()
    const second = renderWithProviders(<VideoToolsSettings />)
    act(() => { fake.emit('videoToolsProgress', { itemId: 'ffmpeg', stage: 'downloading', percentage: 40, message: 'loading 40' }) })
    expect(screen.getByText('loading 40')).toBeTruthy()
    fake.api.videoTools.status.mockResolvedValue({ encoders: [], wrong: [], downloaded: true, canDownload: true })
    await act(async () => { finish() })
    expect(await screen.findByRole('button', { name: t('optimize.removeDownloaded') })).toBeTruthy()
    second.unmount()
  })

  it('says why the download failed meanwhile, once', async () => {
    const first = renderWithProviders(<VideoToolsSettings />)
    fireEvent.click(await screen.findByRole('button', { name: t('optimize.download') }))
    first.unmount()
    await act(async () => { fail(new Error("Error invoking remote method 'video-tools:download': Error: no space")) })
    const second = renderWithProviders(<VideoToolsSettings />)
    expect(screen.getByText('no space')).toBeTruthy()
    expect((await screen.findByRole<HTMLButtonElement>('button', { name: t('optimize.download') })).disabled).toBe(false)
    second.unmount()
    renderWithProviders(<VideoToolsSettings />)
    expect(screen.queryByText('no space')).toBeNull()
  })

  it('keeps a diagnostics run and where its report went', async () => {
    const first = renderWithProviders(<DiagnosticsSettings />)
    fireEvent.click(button(t('diagnostics.collect')))
    fireEvent.click(await screen.findByRole('button', { name: t('diagnostics.pickCurrent') }))
    first.unmount()
    renderWithProviders(<DiagnosticsSettings />)
    expect(button(t('diagnostics.collecting')).disabled).toBe(true)
    await act(async () => { finish({ status: 'saved', path: '/tmp/report.txt' }) })
    expect(screen.getByText(t('diagnostics.saved', { path: '/tmp/report.txt' }))).toBeTruthy()
    expect(button(t('diagnostics.collect')).disabled).toBe(false)
  })

  it('keeps the list of IDs with what failed', async () => {
    fake.api.steam.subscribe.mockImplementation(async (id: string) => {
      if (id === '8888888888') throw new Error('nope')
      return { locked: false, installed: true }
    })
    const first = renderWithProviders(<SubscribeFromListSettings />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '7777777777 8888888888' } })
    fireEvent.click(button(t('subscribeList.start')))
    first.unmount()
    await waitFor(() => { expect(fake.api.steam.subscribe).toHaveBeenCalledTimes(2) })
    renderWithProviders(<SubscribeFromListSettings />)
    expect(await screen.findByText(new RegExp(t('subscribeList.failed', { failed: 1 })))).toBeTruthy()
    expect(document.body.textContent).toContain(t('subscribeList.progress', { subscribed: 1, total: 2, done: 1 }))
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('7777777777 8888888888')
  })
})
