// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { installElectronApi, type FakeElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import { t } from '../../i18n'
import { setShowAdvanced } from '../../hooks/useAdvancedSettings'
import PerformanceSettings from './PerformanceSettings'

let fake: FakeElectronApi

function arrange(config: Record<string, unknown> = {}, environment: Record<string, unknown> = { desktopEnv: 'sway', displayServer: 'wayland' }) {
  fake = installElectronApi({
    config: { get: { engineFlags: {}, engineFlagPresets: [], ...environment, ...config } },
    lwe: { inputFiles: [{ screen: 'DP-1', path: '/run/input-DP-1.json' }] }
  })
}

const render = (onFps = vi.fn<(fps: number | null) => void>(), fps: number | null = 30) =>
  renderWithProviders(<PerformanceSettings defaultFps={fps} onDefaultFpsChanged={onFps} />)

beforeEach(() => {
  setShowAdvanced(true)
  arrange()
})

const switchFor = (label: string) => screen.getByText(label).closest('label')!.querySelector('button') as HTMLButtonElement

describe('flag switches', () => {
  it('turns a flag on and saves all the flags', async () => {
    render()
    await screen.findByText(t('perf.title'))
    fireEvent.click(switchFor(t('flags.disableParticles.label')))
    await waitFor(() => { expect(fake.api.config.setEngineFlags).toHaveBeenCalledWith({ disableParticles: true }) })
  })

  it('turns a flag that is on off again', async () => {
    arrange({ engineFlags: { disableParticles: true, pauseOnFocus: true } })
    render()
    await waitFor(() => { expect(switchFor(t('flags.disableParticles.label')).getAttribute('aria-checked')).toBe('true') })
    fireEvent.click(switchFor(t('flags.disableParticles.label')))
    await waitFor(() => { expect(fake.api.config.setEngineFlags).toHaveBeenCalledWith({ disableParticles: false, pauseOnFocus: true }) })
  })

  it('makes windowed and window-background exclusive', async () => {
    arrange({ engineFlags: { windowed: true } })
    render()
    await screen.findByText(t('perf.windowed'))
    fireEvent.click(switchFor(t('perf.windowBackground')))
    await waitFor(() => { expect(fake.api.config.setEngineFlags).toHaveBeenCalledWith({ windowed: false, windowBackground: true }) })
    fireEvent.click(switchFor(t('perf.windowed')))
    await waitFor(() => { expect(fake.api.config.setEngineFlags).toHaveBeenCalledTimes(2) })
  })

  it('warns about a window background on Wayland', async () => {
    arrange({ engineFlags: { windowBackground: true } }, { desktopEnv: 'kde', displayServer: 'wayland' })
    render()
    await waitFor(() => { expect(document.body.textContent).toContain(t('perf.windowBackgroundWayland', { desktop: 'KDE Plasma' })) })
  })

  it('offers the background layer on KDE and wlroots only, with a warning on KDE Wayland', async () => {
    arrange({ engineFlags: { kdeBackgroundLayer: true } }, { desktopEnv: 'kde', displayServer: 'wayland' })
    render()
    await waitFor(() => { expect(screen.getByText(t('perf.backgroundLayer'))).toBeTruthy() })
    expect(document.body.textContent).toContain(t('perf.backgroundLayerKdeWarning'))
    arrange({}, { desktopEnv: 'gnome', displayServer: 'wayland' })
    document.body.innerHTML = ''
  })

  it('does not offer the background layer on GNOME', async () => {
    arrange({}, { desktopEnv: 'gnome', displayServer: 'x11' })
    render()
    await screen.findByText(t('perf.title'))
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByText(t('perf.backgroundLayer'))).toBeNull()
  })

  it('lists the input files on wlroots compositors', async () => {
    render()
    await waitFor(() => { expect(document.body.textContent).toContain('/run/input-DP-1.json') })
  })

  it('saves the choice lists', async () => {
    render()
    await screen.findByText(t('perf.title'))
    const pause = screen.getByText(t('perf.fullscreenApps')).closest('label')!.querySelector('select') as HTMLSelectElement
    fireEvent.change(pause, { target: { value: pause.options[1].value } })
    await waitFor(() => { expect(fake.api.config.setEngineFlags).toHaveBeenCalledWith({ fullscreenPause: pause.options[1].value }) })
  })
})

describe('advanced settings', () => {
  beforeEach(() => { setShowAdvanced(false) })

  it('hides the rare ones until asked for', async () => {
    render()
    await screen.findByText(t('flags.disableParticles.label'))
    await new Promise((r) => setTimeout(r, 20))
    for (const key of ['flags.noShaderCache.label', 'flags.webFrames.label', 'perf.windowed', 'perf.backgroundLayer', 'perf.clickForwarding'] as const) {
      expect(screen.queryByText(t(key))).toBeNull()
    }
    act(() => { setShowAdvanced(true) })
    expect(screen.getByText(t('flags.webFrames.label'))).toBeTruthy()
    expect(screen.getByText(t('perf.windowed'))).toBeTruthy()
    expect(localStorage.getItem('showAdvancedSettings')).toBe('true')
  })

  it('keeps the ones in use visible', async () => {
    arrange({ engineFlags: { noShaderCache: true, webFrames: 'shm', hwdec: 'auto', windowed: true } })
    render()
    await screen.findByText(t('flags.noShaderCache.label'))
    expect(screen.getByText(t('flags.webFrames.label'))).toBeTruthy()
    expect(screen.getByText(t('perf.windowed'))).toBeTruthy()
    expect(screen.queryByText(t('flags.hwdec.label'))).toBeNull()
    expect(screen.queryByText(t('perf.windowBackground'))).toBeNull()
  })
})

describe('presets', () => {
  const preset = { id: 'mine', name: 'Mine', flags: { disableParticles: true }, fps: 24 }

  it('applies a preset: flags first, then the fps', async () => {
    arrange({ engineFlagPresets: [preset] })
    const onFps = vi.fn<(fps: number | null) => void>()
    render(onFps)
    const row = (await screen.findByText('Mine')).closest('div.flex')!
    fireEvent.click(within(row as HTMLElement).getByRole('button', { name: t('common.apply') }))
    await waitFor(() => { expect(fake.api.config.setDefaultFps).toHaveBeenCalledWith(24) })
    expect(fake.api.config.setEngineFlags).toHaveBeenCalledWith({ disableParticles: true })
    expect(onFps).toHaveBeenCalledWith(24)
  })

  it('turns off what was not on when a preset of its own was saved', async () => {
    arrange({ engineFlags: { disableMouse: true, audioInput: 'mic' }, engineFlagPresets: [preset] })
    render()
    await waitFor(() => { expect(switchFor(t('flags.disableMouse.label')).getAttribute('aria-checked')).toBe('true') })
    const row = (await screen.findByText('Mine')).closest('div.flex')!
    fireEvent.click(within(row as HTMLElement).getByRole('button', { name: t('common.apply') }))
    await waitFor(() => { expect(fake.api.config.setEngineFlags).toHaveBeenLastCalledWith({ audioInput: 'mic', disableParticles: true }) })
  })

  it('keeps the other settings with a built-in preset', async () => {
    arrange({ engineFlags: { disableMouse: true }, engineFlagPresets: [{ id: 'b', name: 'Saver', flags: { shadows: 'disabled' }, builtIn: true }] })
    render()
    await waitFor(() => { expect(switchFor(t('flags.disableMouse.label')).getAttribute('aria-checked')).toBe('true') })
    const row = (await screen.findByText('Saver')).closest('div.flex')!
    fireEvent.click(within(row as HTMLElement).getByRole('button', { name: t('common.apply') }))
    await waitFor(() => { expect(fake.api.config.setEngineFlags).toHaveBeenLastCalledWith({ disableMouse: true, shadows: 'disabled' }) })
  })

  it('creates a preset from the current flags and fps', async () => {
    arrange({ engineFlags: { disableMouse: true } })
    render(undefined, 45)
    await waitFor(() => { expect(switchFor(t('flags.disableMouse.label')).getAttribute('aria-checked')).toBe('true') })
    fireEvent.change(screen.getByPlaceholderText(t('perf.newPreset')), { target: { value: '  Gaming ' } })
    fireEvent.click(screen.getByRole('button', { name: t('common.save') }))
    await waitFor(() => { expect(fake.api.config.setEnginePresets).toHaveBeenCalled() })
    expect(fake.api.config.setEnginePresets.mock.calls[0][0]).toEqual([expect.objectContaining({ name: 'Gaming', flags: { disableMouse: true }, fps: 45 })])
  })

  it('cannot save a preset without a name', async () => {
    render()
    await screen.findByText(t('perf.title'))
    expect((screen.getByRole('button', { name: t('common.save') }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('overwrites and deletes a preset of its own, but not a built-in one', async () => {
    arrange({ engineFlags: { shadows: 'off' }, engineFlagPresets: [preset, { id: 'builtin', name: 'Built in', flags: {}, builtIn: true }] })
    render()
    await screen.findByText('Mine')
    await waitFor(() => { expect(switchFor(t('flags.disableMouse.label')).getAttribute('aria-checked')).toBe('false') })
    await waitFor(() => { expect(fake.api.config.get).toHaveBeenCalled() })
    expect(screen.getAllByTitle(t('perf.deletePreset'))).toHaveLength(1)
    fireEvent.click(screen.getByTitle(t('perf.overwritePreset')))
    await waitFor(() => { expect(fake.api.config.setEnginePresets).toHaveBeenCalledTimes(1) })
    expect(fake.api.config.setEnginePresets.mock.calls[0][0][0]).toMatchObject({ id: 'mine', flags: { shadows: 'off' }, fps: 30 })
    fireEvent.click(screen.getByTitle(t('perf.deletePreset')))
    await waitFor(() => { expect(fake.api.config.setEnginePresets).toHaveBeenCalledTimes(2) })
    expect(fake.api.config.setEnginePresets.mock.calls[1][0].map((p: { id: string }) => p.id)).toEqual(['builtin'])
  })
})
