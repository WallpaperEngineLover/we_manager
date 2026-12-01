// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_APPEARANCE } from '@shared/appearance'
import { installElectronApi, type FakeElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import { t } from '../../i18n'

vi.hoisted(() => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined })
  })
})

const { default: AppearanceSettings } = await import('./AppearanceSettings')

let fake: FakeElectronApi

function arrange(config: Record<string, unknown> = {}) {
  fake = installElectronApi({
    config: { get: { appearance: DEFAULT_APPEARANCE, windowTranslucent: false, desktopEnv: 'kde', appearanceRestartNeeded: false, trayEnabled: false, language: 'system', uiLanguage: 'en', ...config } }
  })
}

beforeEach(() => { arrange() })

describe('AppearanceSettings', () => {
  it('shows nothing until the config is loaded', () => {
    const { container } = renderWithProviders(<AppearanceSettings />)
    expect(container.textContent).toBe('')
  })

  it('saves a theme change and applies it right away', async () => {
    renderWithProviders(<AppearanceSettings />)
    fireEvent.click(await screen.findByText(t('appearance.light')))
    await waitFor(() => { expect(fake.api.config.setAppearance).toHaveBeenCalledWith({ ...DEFAULT_APPEARANCE, theme: 'light' }) })
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('saves an accent preset', async () => {
    renderWithProviders(<AppearanceSettings />)
    await screen.findByText(t('appearance.title'))
    const presets = document.querySelectorAll<HTMLButtonElement>('button[title]')
    const rose = [...presets].find((b) => b.title === 'Rose' || b.title.length > 0 && b.style.background)!
    fireEvent.click(rose)
    await waitFor(() => { expect(fake.api.config.setAppearance).toHaveBeenCalled() })
    expect(fake.api.config.setAppearance.mock.calls[0][0].accentHue).not.toBeUndefined()
  })

  it('previews the hue while dragging and saves when released', async () => {
    renderWithProviders(<AppearanceSettings />)
    const hue = (await screen.findByLabelText(t('appearance.accentHue'))) as HTMLInputElement
    fireEvent.change(hue, { target: { value: '200' } })
    expect(fake.api.config.setAppearance).not.toHaveBeenCalled()
    expect(document.documentElement.style.getPropertyValue('--accent-hue')).toBe('200')
    fireEvent.pointerUp(hue)
    await waitFor(() => { expect(fake.api.config.setAppearance).toHaveBeenCalledWith(expect.objectContaining({ accentHue: 200 })) })
  })

  it('saves the opacity when released, and the preview mode', async () => {
    renderWithProviders(<AppearanceSettings />)
    const opacity = (await screen.findByLabelText(t('appearance.opacity'))) as HTMLInputElement
    fireEvent.change(opacity, { target: { value: '70' } })
    fireEvent.keyUp(opacity, { key: 'ArrowLeft' })
    await waitFor(() => { expect(fake.api.config.setAppearance).toHaveBeenCalledWith(expect.objectContaining({ windowOpacity: 70 })) })
    fireEvent.click(screen.getByText(t('appearance.onHover')))
    await waitFor(() => { expect(fake.api.config.setAppearance).toHaveBeenLastCalledWith(expect.objectContaining({ previewAnimation: 'hover' })) })
  })

  it('offers blur only on KDE with a translucent window', async () => {
    arrange({ desktopEnv: 'gnome' })
    const first = renderWithProviders(<AppearanceSettings />)
    await screen.findByText(t('appearance.blurKdeOnly'))
    expect((screen.getByRole('switch') as HTMLButtonElement).disabled).toBe(true)
    first.unmount()
    arrange({ appearance: { ...DEFAULT_APPEARANCE, windowOpacity: 70 } })
    renderWithProviders(<AppearanceSettings />)
    await screen.findByText(t('appearance.blurKde'))
    const toggle = screen.getByRole('switch') as HTMLButtonElement
    expect(toggle.disabled).toBe(false)
    fireEvent.click(toggle)
    await waitFor(() => { expect(fake.api.config.setAppearance).toHaveBeenCalledWith(expect.objectContaining({ blur: true })) })
  })

  it('says a restart is needed, and mentions the tray when it is on', async () => {
    arrange({ appearanceRestartNeeded: true })
    const first = renderWithProviders(<AppearanceSettings />)
    await screen.findByText(t('appearance.restart'))
    first.unmount()
    arrange({ appearanceRestartNeeded: true, trayEnabled: true })
    renderWithProviders(<AppearanceSettings />)
    expect(await screen.findByText(t('appearance.restartTray'))).toBeTruthy()
  })
})
