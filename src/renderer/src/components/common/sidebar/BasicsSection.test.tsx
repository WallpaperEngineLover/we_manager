// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { WallpaperMeta } from '@shared/types'
import { installElectronApi, type FakeElectronApi } from '../../../test-utils/electronApi'
import { renderWithProviders } from '../../../test-utils/render'
import { t } from '../../../i18n'
import BasicsSection from './BasicsSection'
import type { SceneSectionProps } from './sidebarPersist'

let fake: FakeElectronApi

function props(meta: Partial<WallpaperMeta> | null, extra: Partial<SceneSectionProps> = {}): SceneSectionProps {
  return {
    id: '1',
    meta: meta ? ({ type: 'video', ...meta } as WallpaperMeta) : null,
    localPath: '/lib/1', stamp: 's',
    lweInstalled: true,
    live: false,
    persist: vi.fn<SceneSectionProps['persist']>(() => Promise.resolve()),
    preview: vi.fn<SceneSectionProps['preview']>(),
    ...extra
  }
}

beforeEach(() => {
  fake = installElectronApi({ config: { get: { engineFlags: { automute: true } } } })
})

// the section starts closed
function view(p: SceneSectionProps) {
  const result = renderWithProviders(<BasicsSection {...p} />)
  fireEvent.click(screen.getByText(t('detail.basics')))
  return result
}

const numberFields = () => [...document.querySelectorAll('input[type=number]')] as HTMLInputElement[]
const sliders = () => screen.getAllByRole('slider') as HTMLInputElement[]

describe('BasicsSection', () => {
  it('shows nothing for applications, without files or without the engine', () => {
    const a = renderWithProviders(<BasicsSection {...props({ type: 'application' })} />)
    expect(a.container.textContent).toBe('')
    const b = renderWithProviders(<BasicsSection {...props({}, { localPath: undefined })} />)
    expect(b.container.textContent).toBe('')
    const c = renderWithProviders(<BasicsSection {...props({}, { lweInstalled: false })} />)
    expect(c.container.textContent).toBe('')
  })

  it('shows the saved values', () => {
    view(props({ zoom: 1.5, playbackSpeed: 0.5, volumeOverride: 64, scalingMode: 'fill', fpsOverride: 24, cornerColor: '#ff0000' }))
    expect(screen.getByText('150%')).toBeTruthy()
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('fill')
    expect(numberFields().map((f) => f.value)).toEqual(['50', '24'])
    expect((document.querySelector('input[type=color]') as HTMLInputElement).value).toBe('#ff0000')
  })

  it('saves a typed FPS limit as a whole number, the engine starts with nothing else', async () => {
    const p = props({ fpsOverride: 24 })
    view(p)
    const fps = numberFields()[1]
    fireEvent.change(fps, { target: { value: '29.5' } })
    fireEvent.blur(fps)
    await waitFor(() => { expect(p.persist).toHaveBeenCalledWith({ fpsOverride: 29 }) })
  })

  it('saves a new scaling mode only when it differs', async () => {
    const p = props({ scalingMode: 'fit' })
    view(p)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'fit' } })
    expect(p.persist).not.toHaveBeenCalled()
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'stretch' } })
    await waitFor(() => { expect(p.persist).toHaveBeenCalledWith({ scalingMode: 'stretch' }) })
  })

  it('previews a zoom change while dragging and saves it when released', async () => {
    const p = props({ zoom: 1 })
    view(p)
    const zoom = sliders()[0]
    fireEvent.pointerDown(zoom)
    fireEvent.change(zoom, { target: { value: '200' } })
    expect(p.preview).toHaveBeenCalledWith({ zoom: 2 })
    expect(screen.getByText('200%')).toBeTruthy()
    fireEvent.pointerUp(zoom)
    await waitFor(() => { expect(p.persist).toHaveBeenCalledWith({ zoom: 2 }) })
  })

  it('saves a typed playback speed within its limits', async () => {
    const p = props({ playbackSpeed: 1 })
    view(p)
    const field = numberFields()[0]
    fireEvent.change(field, { target: { value: '500' } })
    fireEvent.blur(field)
    await waitFor(() => { expect(p.persist).toHaveBeenCalledWith({ playbackSpeed: 2 }) })
  })

  it('saves the fps limit, and clears it with an empty field', async () => {
    const p = props({ fpsOverride: 30 })
    view(p)
    const field = numberFields()[1]
    fireEvent.change(field, { target: { value: '999' } })
    fireEvent.blur(field)
    await waitFor(() => { expect(p.persist).toHaveBeenCalledWith({ fpsOverride: 240 }) })
    fireEvent.change(field, { target: { value: '' } })
    fireEvent.blur(field)
    await waitFor(() => { expect(p.persist).toHaveBeenCalledWith({ fpsOverride: undefined }) })
  })

  it('leaves the speed and the fps limit alone when nothing new was typed', async () => {
    const p = props({ playbackSpeed: 1, fpsOverride: 120 })
    view(p)
    const [speed, fps] = numberFields()
    fireEvent.change(speed, { target: { value: '' } })
    fireEvent.blur(speed)
    fireEvent.focus(fps)
    fireEvent.blur(fps)
    await Promise.resolve()
    expect(p.persist).not.toHaveBeenCalled()
    expect(speed.value).toBe('100')
  })

  it('keeps the controls usable during a save and saves the last color picked', async () => {
    const ends: (() => void)[] = []
    const p = props({ zoom: 1 }, { persist: vi.fn<SceneSectionProps['persist']>(() => new Promise<void>((r) => { ends.push(r) })) })
    view(p)
    const color = document.querySelector('input[type=color]') as HTMLInputElement
    for (const value of ['#000011', '#000022', '#0000ff']) fireEvent.change(color, { target: { value } })
    expect(color.disabled).toBe(false)
    expect(color.value).toBe('#0000ff')
    ends[0]()
    await waitFor(() => { expect(vi.mocked(p.persist).mock.calls).toEqual([[{ cornerColor: '#000011' }], [{ cornerColor: '#0000ff' }]]) })

    const zoom = sliders()[0]
    zoom.focus()
    fireEvent.keyDown(zoom, { key: 'ArrowRight' })
    fireEvent.change(zoom, { target: { value: '101' } })
    fireEvent.keyUp(zoom, { key: 'ArrowRight' })
    expect(p.persist).toHaveBeenLastCalledWith({ zoom: 1.01 })
    expect(zoom.disabled).toBe(false)
  })

  it('saves the corner color', async () => {
    const p = props({})
    view(p)
    fireEvent.change(document.querySelector('input[type=color]')!, { target: { value: '#00ff00' } })
    await waitFor(() => { expect(p.persist).toHaveBeenCalledWith({ cornerColor: '#00ff00' }) })
  })

  it('has a volume control for videos and scenes only', () => {
    view(props({ type: 'video' }))
    expect(sliders()).toHaveLength(3)
    cleanup()
    view(props({ type: 'web' }))
    expect(sliders()).toHaveLength(2)
  })

  it('turns the automute exception on and off', async () => {
    const p = props({ type: 'video', engineFlags: {} })
    view(p)
    const toggle = await screen.findByRole('button', { name: t('detail.automuteIgnore') })
    fireEvent.click(toggle)
    await waitFor(() => { expect(p.persist).toHaveBeenCalledWith({ engineFlags: { automute: false } }) })
    expect(fake.api.config.get).toHaveBeenCalled()
  })

  it('shows the automute exception for a wallpaper that has one even without the global setting', async () => {
    fake.api.config.get.mockResolvedValue({ engineFlags: {} })
    const p = props({ type: 'scene', engineFlags: { automute: false } })
    view(p)
    const toggle = await screen.findByRole('button', { name: t('detail.automuteIgnore') })
    fireEvent.click(toggle)
    await waitFor(() => { expect(p.persist).toHaveBeenCalled() })
    expect(vi.mocked(p.persist).mock.calls[0][0]).toEqual({ engineFlags: undefined })
  })
})
