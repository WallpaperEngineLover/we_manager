import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_APPEARANCE, type Appearance } from '@shared/appearance'

const h = vi.hoisted(() => ({
  appearance: null as unknown as Appearance,
  ozone: '',
  dark: true,
  desktop: 'kde',
  relaunch: null as unknown as (args: string[], mode: string) => void,
  theme: { themeSource: '', shouldUseDarkColors: true }
}))
h.relaunch = vi.fn<(args: string[], mode: string) => void>()

vi.mock('electron', () => ({
  app: { commandLine: { getSwitchValue: () => h.ozone } },
  nativeTheme: h.theme
}))
vi.mock('./config.service', () => ({ getAppearance: () => h.appearance }))
vi.mock('../utils/platform', async (importOriginal) => ({ ...(await importOriginal<typeof import('../utils/platform')>()), detectDesktopEnv: () => h.desktop }))
vi.mock('../utils/relaunch', () => ({ relaunchApp: h.relaunch }))

let svc: typeof import('./appearance.service')
const env = { ...process.env }

const look = (patch: Partial<Appearance> = {}): Appearance => ({ ...DEFAULT_APPEARANCE, ...patch })

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  h.appearance = look()
  h.ozone = ''
  h.desktop = 'kde'
  h.theme.shouldUseDarkColors = true
  process.env = { ...env, WAYLAND_DISPLAY: 'wayland-0', DISPLAY: ':0' }
  delete process.env.ELECTRON_OZONE_PLATFORM_HINT
  svc = await import('./appearance.service')
})

afterEach(() => {
  process.env = { ...env }
})

describe('prepareAppearance', () => {
  it('does not take the hint Electron no longer reads for X11', () => {
    process.env.ELECTRON_OZONE_PLATFORM_HINT = 'x11'
    h.appearance = look({ windowOpacity: 80, blur: true })
    svc.prepareAppearance()
    expect(h.relaunch).toHaveBeenCalled()
  })

  it('relaunches on X11 when KDE on Wayland needs blur', () => {
    h.appearance = look({ windowOpacity: 80, blur: true })
    svc.prepareAppearance()
    expect(h.relaunch).toHaveBeenCalledWith(expect.arrayContaining(['--ozone-platform=x11']), 'exit')
  })

  it.each([
    ['no blur wanted', { windowOpacity: 80, blur: false }, 'kde', '', ':0'],
    ['not KDE', { windowOpacity: 80, blur: true }, 'gnome', '', ':0'],
    ['already X11', { windowOpacity: 80, blur: true }, 'kde', 'x11', ':0'],
    ['no XWayland', { windowOpacity: 80, blur: true }, 'kde', '', '']
  ])('does not relaunch with %s', (_name, patch, desktop, ozone, display) => {
    h.appearance = look(patch)
    h.desktop = desktop
    h.ozone = ozone
    if (display) process.env.DISPLAY = display
    else delete process.env.DISPLAY
    svc.prepareAppearance()
    expect(h.relaunch).not.toHaveBeenCalled()
  })
})

describe('launch appearance and restart need', () => {
  it('uses the saved look until the app has prepared one', () => {
    h.appearance = look({ accentHue: 12 })
    expect(svc.getLaunchAppearance().accentHue).toBe(12)
  })

  it('needs a restart when transparency changes', () => {
    svc.prepareAppearance()
    expect(svc.isAppearanceRestartNeeded()).toBe(false)
    h.appearance = look({ windowOpacity: 70 })
    expect(svc.isAppearanceRestartNeeded()).toBe(true)
  })

  it('needs a restart for blur on Wayland, not on X11', () => {
    h.appearance = look({ windowOpacity: 70 })
    h.desktop = 'gnome'
    svc.prepareAppearance()
    h.appearance = look({ windowOpacity: 70, blur: true })
    expect(svc.isAppearanceRestartNeeded()).toBe(true)
    h.ozone = 'x11'
    expect(svc.isAppearanceRestartNeeded()).toBe(false)
  })
})

describe('window options', () => {
  it('makes a translucent window transparent', () => {
    h.appearance = look({ windowOpacity: 70, theme: 'light' })
    svc.prepareAppearance()
    expect(svc.windowAppearanceOptions()).toEqual({ transparent: true, backgroundColor: '#00000000' })
    expect(h.theme.themeSource).toBe('light')
  })

  it('picks the background from the theme', () => {
    h.appearance = look({ theme: 'dark' })
    svc.prepareAppearance()
    expect(svc.windowAppearanceOptions().backgroundColor).toBe('#0e0f12')
    h.appearance = look({ theme: 'light' })
    svc.prepareAppearance()
    expect(svc.windowAppearanceOptions().backgroundColor).toBe('#f3f4f7')
    h.appearance = look({ theme: 'system' })
    svc.prepareAppearance()
    h.theme.shouldUseDarkColors = false
    expect(svc.windowAppearanceOptions().backgroundColor).toBe('#f3f4f7')
  })

  it('applies a live theme change', () => {
    svc.applyLiveAppearance(look({ theme: 'light' }))
    expect(h.theme.themeSource).toBe('light')
  })

  it('hooks the window events without touching X11 on Wayland', () => {
    const handlers: Record<string, () => void> = {}
    const win = {
      once: (e: string, cb: () => void) => { handlers[e] = cb },
      on: (e: string, cb: () => void) => { handlers[e] = cb },
      isDestroyed: () => false
    }
    svc.attachAppearance(win as never)
    expect(() => { handlers['ready-to-show'](); handlers.show() }).not.toThrow()
  })
})
