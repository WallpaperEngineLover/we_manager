import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  platform: 'linux',
  displayServer: 'wayland',
  desktop: 'sway',
  commands: new Set<string>(),
  lweInstalled: true,
  exec: vi.fn<(...args: unknown[]) => Promise<unknown>>(() => Promise.resolve({ stdout: '' })),
  launch: vi.fn<(path: string, opts: unknown) => Promise<void>>(() => Promise.resolve()),
  ensureDependency: vi.fn<(w: unknown, mode?: string) => Promise<void>>(() => Promise.resolve()),
  cfg: { volume: 15, defaultFps: null as number | null, recommended: false, recommendedWeb: false, flags: {} as Record<string, unknown> },
  videoFps: vi.fn<(file: string) => Promise<number | undefined>>(),
  hyprpaper: { has: false, prefers: false },
  swww: null as string | null
}))

vi.mock('os', async (orig) => ({ ...(await orig<typeof import('os')>()), platform: () => m.platform }))
vi.mock('../utils/platform', () => ({ detectDisplayServer: () => m.displayServer, detectDesktopEnv: () => m.desktop }))
vi.mock('../utils/flatpak', () => ({
  hostCommand: (file: string, args: string[]) => [file, args],
  isHostCommandAvailable: (c: string) => m.commands.has(c)
}))
vi.mock('../utils/exec', () => ({ execFileAsync: m.exec }))
vi.mock('./lwe-binary', () => ({ getLweStatus: () => ({ installed: m.lweInstalled }) }))
vi.mock('./lwe-launch', () => ({ launchLweAsync: m.launch }))
vi.mock('./dependency.service', () => ({ ensureDependencyInstalled: m.ensureDependency }))
vi.mock('./config.service', () => ({
  getDefaultFps: () => m.cfg.defaultFps,
  getGlobalEngineFlags: () => m.cfg.flags,
  getRecommendedFpsEnabled: () => m.cfg.recommended,
  getRecommendedWebFpsEnabled: () => m.cfg.recommendedWeb,
  getDefaultWallpaperVolume: () => m.cfg.volume
}))
vi.mock('../utils/video', () => ({ findWallpaperVideoFile: () => '/v.mp4', getVideoFps: m.videoFps }))
vi.mock('./static-wallpaper.service', () => ({
  applyHyprpaper: vi.fn<(p: string) => Promise<void>>(() => Promise.resolve()),
  applySwaybg: vi.fn<(p: string) => Promise<void>>(() => Promise.resolve()),
  applySwww: vi.fn<(p: string) => Promise<void>>(() => Promise.resolve()),
  hasHyprpaper: () => m.hyprpaper.has,
  prefersHyprpaper: () => m.hyprpaper.prefers,
  swwwCommand: () => m.swww
}))

const svc = await import('./wallpaper.service')
const statics = await import('./static-wallpaper.service')

const wp = (extra: Record<string, unknown> = {}) => ({ id: '1', type: 'scene', localPath: '/w/1', tags: [], ...extra }) as never

beforeEach(() => {
  vi.clearAllMocks()
  m.platform = 'linux'
  m.displayServer = 'wayland'
  m.desktop = 'sway'
  m.commands = new Set()
  m.lweInstalled = true
  m.cfg = { volume: 15, defaultFps: null, recommended: false, recommendedWeb: false, flags: {} }
  m.hyprpaper = { has: false, prefers: false }
  m.swww = null
  svc.invalidateEnvCache()
})

describe('detectEnvironment', () => {
  it('recommends the desktop setting tool on GNOME and KDE', () => {
    m.desktop = 'gnome'
    expect(svc.detectEnvironment().recommendedBackend).toBe('gsettings')
    svc.invalidateEnvCache()
    m.desktop = 'kde'
    m.commands.add('qdbus')
    const env = svc.detectEnvironment()
    expect(env.recommendedBackend).toBe('qdbus')
    expect(env.availableBackends).toContain('qdbus')
  })

  it('prefers swww, then swaybg, on a Wayland compositor', () => {
    m.swww = 'swww'
    m.commands.add('swaybg')
    expect(svc.detectEnvironment().recommendedBackend).toBe('swww')
    svc.invalidateEnvCache()
    m.swww = null
    expect(svc.detectEnvironment().recommendedBackend).toBe('swaybg')
  })

  it('falls back to feh and to auto', () => {
    m.displayServer = 'x11'
    m.commands.add('feh')
    expect(svc.detectEnvironment().recommendedBackend).toBe('feh')
    svc.invalidateEnvCache()
    m.commands.clear()
    expect(svc.detectEnvironment().recommendedBackend).toBe('auto')
  })

  it('recommends what applying without a choice would use', () => {
    m.desktop = 'kde'
    expect(svc.detectEnvironment().recommendedBackend).toBe('auto')
    svc.invalidateEnvCache()
    m.desktop = 'i3'
    m.displayServer = 'x11'
    m.commands.add('xwallpaper')
    expect(svc.detectEnvironment().recommendedBackend).toBe('xwallpaper')
    svc.invalidateEnvCache()
    m.commands.add('swaybg')
    const env = svc.detectEnvironment()
    expect(env.availableBackends).toContain('swaybg')
    expect(env.recommendedBackend).toBe('xwallpaper')
  })

  it('uses hyprpaper on Hyprland when it is set up for it', () => {
    m.desktop = 'hyprland'
    m.hyprpaper = { has: true, prefers: true }
    const env = svc.detectEnvironment()
    expect(env.availableBackends).toContain('hyprpaper')
    expect(env.recommendedBackend).toBe('hyprpaper')
  })

  it('knows the other platforms and caches the answer', () => {
    m.platform = 'win32'
    expect(svc.detectEnvironment()).toMatchObject({ availableBackends: ['windows'], recommendedBackend: 'windows' })
    m.platform = 'linux'
    expect(svc.detectEnvironment().recommendedBackend).toBe('windows')
    svc.invalidateEnvCache()
    m.platform = 'darwin'
    expect(svc.detectEnvironment().recommendedBackend).toBe('macos')
  })
})

describe('applyWallpaper', () => {
  it('uses the chosen backend', async () => {
    await svc.applyWallpaper('/i.png', 'feh')
    expect(m.exec).toHaveBeenCalledWith('feh', ['--bg-fill', '/i.png'])
    await svc.applyWallpaper('/i.png', 'xwallpaper')
    expect(m.exec).toHaveBeenLastCalledWith('xwallpaper', ['--zoom', '/i.png'])
    await svc.applyWallpaper('/i.png', 'gsettings')
    expect(m.exec.mock.calls.at(-1)![0]).toBe('gsettings')
    await svc.applyWallpaper('/i.png', 'qdbus')
    expect(m.exec.mock.calls.at(-1)![0]).toBe('qdbus')
    await svc.applyWallpaper('/i.png', 'swww')
    expect(statics.applySwww).toHaveBeenCalledWith('/i.png')
    await svc.applyWallpaper('/i.png', 'swaybg')
    await svc.applyWallpaper('/i.png', 'hyprpaper')
    expect(statics.applySwaybg).toHaveBeenCalled()
    expect(statics.applyHyprpaper).toHaveBeenCalled()
  })

  it('rejects a backend it does not know', async () => {
    await expect(svc.applyWallpaper('/i.png', 'nope' as never)).rejects.toThrow(/Unknown backend/)
  })

  it.each([
    ['gnome', 'x11', [], 'gsettings'],
    ['kde', 'wayland', ['qdbus'], 'qdbus'],
    ['i3', 'x11', ['feh'], 'feh'],
    ['i3', 'x11', ['xwallpaper'], 'xwallpaper']
  ])('picks a backend on %s/%s when none is given', async (desktop, server, commands, expected) => {
    m.desktop = desktop
    m.displayServer = server
    m.commands = new Set(commands)
    await svc.applyWallpaper('/i.png')
    expect(m.exec.mock.calls.at(-1)![0]).toBe(expected)
  })

  it('uses swaybg on a Wayland compositor without swww', async () => {
    m.commands = new Set(['swaybg', 'feh'])
    await svc.applyWallpaper('/i.png')
    expect(statics.applySwaybg).toHaveBeenCalledWith('/i.png')
  })

  it('explains when no tool is installed', async () => {
    m.displayServer = 'x11'
    await expect(svc.applyWallpaper('/i.png')).rejects.toThrow(/No supported wallpaper backend/)
  })

  it('works on macOS and Windows and refuses unknown systems', async () => {
    m.platform = 'darwin'
    await svc.applyWallpaper('/i.png')
    expect(m.exec.mock.calls.at(-1)![0]).toBe('osascript')
    m.platform = 'win32'
    await svc.applyWallpaper('/i.png')
    expect(m.exec.mock.calls.at(-1)![0]).toBe('powershell')
    m.platform = 'plan9'
    await expect(svc.applyWallpaper('/i.png')).rejects.toThrow(/Unsupported platform/)
  })
})

describe('lweOptionsFor', () => {
  it('takes the fps from the options, then the wallpaper, then the default', async () => {
    expect((await svc.lweOptionsFor(wp(), { fps: 20 })).fps).toBe(20)
    expect((await svc.lweOptionsFor(wp({ fpsOverride: 24 }))).fps).toBe(24)
    m.cfg.defaultFps = 45
    expect((await svc.lweOptionsFor(wp())).fps).toBe(45)
  })

  it('uses the video frame rate when recommended fps is on', async () => {
    m.cfg.recommended = true
    m.videoFps.mockResolvedValue(30)
    expect((await svc.lweOptionsFor(wp({ type: 'video' }))).fps).toBe(30)
    expect((await svc.lweOptionsFor(wp({ type: 'scene' }))).fps).toBeUndefined()
  })

  it('caps web wallpapers when asked to', async () => {
    m.cfg.recommendedWeb = true
    expect((await svc.lweOptionsFor(wp({ type: 'web' }))).fps).toBeGreaterThan(0)
  })

  it('passes the per-wallpaper settings on', async () => {
    const o = await svc.lweOptionsFor(wp({ xrayDisabled: true, zoom: 2, volumeOverride: 10, disableParallax: true, type: 'video' }), { volume: 50 })
    expect(o).toMatchObject({ xrayMode: 'disabled', zoom: 2, volume: 50, disableParallax: true, expandCanvas: false })
    expect((await svc.lweOptionsFor(wp({ xrayFullReveal: true }))).xrayMode).toBe('full')
    expect((await svc.lweOptionsFor(wp())).xrayMode).toBe('normal')
    expect((await svc.lweOptionsFor(wp({ volumeOverride: 10 }))).volume).toBe(10)
  })

  it('sends the default volume only when it differs from the engine default', async () => {
    expect((await svc.lweOptionsFor(wp())).volume).toBeUndefined()
    m.cfg.volume = 40
    expect((await svc.lweOptionsFor(wp())).volume).toBe(40)
    expect((await svc.lweOptionsFor(wp({ volumeOverride: 10 }))).volume).toBe(10)
    expect((await svc.lweOptionsFor(wp(), { volume: 0 })).volume).toBe(0)
  })

  it('lets the launch override the transition', async () => {
    const o = await svc.lweOptionsFor(wp(), { transition: 'fade' as never, transitionDuration: 'long' as never })
    expect(o.engineFlags).toMatchObject({ transition: 'fade' })
  })
})

describe('classification', () => {
  it('knows which types animate', () => {
    expect(svc.isAnimatedWallpaper(wp({ type: 'video' }))).toBe(true)
    expect(svc.isAnimatedWallpaper(wp({ type: 'image' }))).toBe(true)
    expect(svc.isAnimatedWallpaper(wp({ type: 'application' }))).toBe(false)
  })

  it('uses the engine only for animated wallpapers on Linux with the engine installed', () => {
    expect(svc.usesEngine(wp())).toBe(true)
    m.lweInstalled = false
    expect(svc.usesEngine(wp())).toBe(false)
    m.lweInstalled = true
    expect(svc.usesEngine(wp({ type: 'application' }))).toBe(false)
    m.platform = 'win32'
    expect(svc.usesEngine(wp())).toBe(false)
  })
})

describe('applyWallpaperMeta', () => {
  it('launches the engine for animated wallpapers', async () => {
    await expect(svc.applyWallpaperMeta(wp(), { screen: 'DP-1', forceFresh: true })).resolves.toBe('/w/1')
    expect(m.ensureDependency).toHaveBeenCalled()
    expect(m.launch).toHaveBeenCalledWith('/w/1', expect.objectContaining({ screen: 'DP-1', forceFresh: true }))
  })

  it('needs a local path', async () => {
    await expect(svc.applyWallpaperMeta(wp({ localPath: undefined }))).rejects.toThrow(/no local path/)
  })

  it('sets a static image for other wallpapers, preferring the preview', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-'))
    fs.writeFileSync(path.join(dir, 'a.png'), '')
    fs.writeFileSync(path.join(dir, 'preview.jpg'), '')
    m.commands.add('feh')
    m.displayServer = 'x11'
    await expect(svc.applyWallpaperMeta(wp({ type: 'application', localPath: dir }), { backend: 'feh' })).resolves.toBe(path.join(dir, 'preview.jpg'))
  })

  it('takes any image, or a file as it is, and complains about empty or missing folders', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-'))
    fs.writeFileSync(path.join(dir, 'pic.PNG'), '')
    await expect(svc.applyWallpaperMeta(wp({ type: 'application', localPath: dir }), { backend: 'feh' })).resolves.toBe(path.join(dir, 'pic.PNG'))
    const file = path.join(dir, 'pic.PNG')
    await expect(svc.applyWallpaperMeta(wp({ type: 'application', localPath: file }), { backend: 'feh' })).resolves.toBe(file)
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-'))
    await expect(svc.applyWallpaperMeta(wp({ type: 'application', localPath: empty }), { backend: 'feh' })).rejects.toThrow(/No image found/)
    await expect(svc.applyWallpaperMeta(wp({ type: 'application', localPath: '/does/not/exist' }), { backend: 'feh' })).rejects.toThrow(/Directory not found/)
  })
})
