import * as os from 'os'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  wallpapers: [] as Record<string, unknown>[],
  instances: [] as Record<string, unknown>[],
  histories: [] as Record<string, unknown>[],
  exitCb: null as null | ((info: Record<string, unknown>) => void),
  apply: vi.fn<(w: unknown, o: unknown) => Promise<void>>(() => Promise.resolve()),
  installed: true,
  show: vi.fn<(w: unknown, screen: string, o: unknown) => Promise<boolean>>(() => Promise.resolve(true)),
  span: vi.fn<(w: unknown, screens: string[], o: unknown) => Promise<boolean>>(() => Promise.resolve(true)),
  split: vi.fn<(screen: string) => Promise<void>>(() => Promise.resolve()),
  stopDisplay: vi.fn<(screen: string) => Promise<void>>(() => Promise.resolve()),
  setStats: vi.fn<(on: boolean) => void>(),
  suspend: vi.fn<(screen: string) => () => void>(),
  keep: vi.fn<(screen: string) => () => void>(),
  release: vi.fn<() => void>(),
  playback: [] as Record<string, unknown>[],
  exec: vi.fn<(file: string, args: string[], opts: unknown) => Promise<{ stdout: string; stderr: string }>>(),
  flatpak: false
}))

vi.mock('electron', () => ({ app: { getVersion: () => '9.9.9', isPackaged: false } }))
vi.mock('./library.service', () => ({
  getAllWallpapers: () => m.wallpapers,
  getWallpaper: (id: string) => m.wallpapers.find((w) => w.id === id)
}))
vi.mock('./wallpaper.service', () => ({ applyWallpaperMeta: m.apply }))
vi.mock('./lwe-binary', () => ({
  getLweStatus: () => ({ installed: m.installed, path: '/bin/lwe', version: '1.0' }),
  setDiagnosticStats: m.setStats
}))
vi.mock('./lwe-instances', () => ({
  getEngineHistory: () => m.histories,
  getRunningInstances: () => m.instances,
  onLweExit: (cb: (info: Record<string, unknown>) => void) => { m.exitCb = cb; return () => { m.exitCb = null } }
}))
vi.mock('./display.service', () => ({ stopDisplay: m.stopDisplay, showWallpaper: m.show, showSpan: m.span, showSplitScreen: m.split }))
vi.mock('../i18n', () => ({ t: (k: string) => k }))
vi.mock('./lwe-args', () => ({ ALL_SCREENS: '*' }))
vi.mock('./playlist-pause.service', () => ({ keepPlaying: m.keep }))
vi.mock('./playlist-player.service', () => ({
  getPlaybackStates: () => m.playback,
  restoreVolume: () => 77,
  suspendPlaylist: m.suspend
}))
vi.mock('../utils/platform', () => ({
  detectDesktopEnv: () => 'kde',
  detectDisplayServer: () => 'wayland',
  getConnectedScreens: () => ['DP-1'],
  runningAppImage: () => null
}))
vi.mock('../utils/flatpak', () => ({ hostCommand: (c: string, a: string[]) => [c, a], hostAppPath: () => '/app', isFlatpak: () => m.flatpak }))
vi.mock('timers/promises', () => ({ setTimeout: () => Promise.resolve() }))
vi.mock('../utils/exec', () => ({ execFileAsync: m.exec }))
vi.mock('../utils/instanceCover', () => ({
  instanceDrawingOn: (instances: Record<string, unknown>[], screen: string) => instances.find((i) => i.screen === screen)
}))

const diag = await import('./diagnostics.service')

beforeEach(() => {
  vi.clearAllMocks()
  m.keep.mockReturnValue(m.release)
  m.wallpapers = [{ id: '1', title: 'Wall', type: 'scene', localPath: '/lib/1' }]
  m.instances = []
  m.histories = []
  m.playback = []
  m.flatpak = false
  m.installed = true
  m.exitCb = null
  m.exec.mockImplementation(async (file) => {
    if (file === 'lspci') return { stdout: '00:02.0 VGA compatible controller: Intel\n00:1f.0 ISA bridge', stderr: '' }
    if (file === 'eglinfo') return { stdout: '', stderr: 'OpenGL renderer string: llvmpipe' }
    throw Object.assign(new Error('spawn x ENOENT'), { code: 'ENOENT' })
  })
})

describe('collectDiagnostics', () => {
  it('needs a running engine unless a wallpaper is named', async () => {
    await expect(diag.collectDiagnostics()).rejects.toBeInstanceOf(diag.NoEngineRunningError)
  })

  it('reports the system, graphics and engine output of what is running', async () => {
    m.instances = [{ pid: 42, screen: 'DP-1', wallpaperPath: '/lib/1', split: false, span: null }]
    m.histories = [{
      screen: 'DP-1', wallpaperPath: '/lib/1', pid: 42, startedAt: 0,
      lines: ['OpenGL renderer: llvmpipe (LLVM)', 'FRAME-STATS fps=12', 'plain line']
    }]
    const report = await diag.collectDiagnostics(5)
    expect(report).toContain('WE Manager diagnostics')
    expect(report).toContain('PROBLEM: the engine renders on the CPU')
    expect(report).toContain('DP-1: fps=12')
    expect(report).toContain('WE Manager: 9.9.9 (source)')
    expect(report).toContain('Desktop: kde on wayland')
    expect(report).toContain('00:02.0 VGA')
    expect(report).not.toContain('ISA bridge')
    expect(report).toContain('(not installed)')
    expect(report).toContain('Engine output: DP-1 (pid 42)')
    expect(m.setStats).toHaveBeenCalledWith(true)
    expect(m.setStats).toHaveBeenLastCalledWith(false)
    expect(m.apply).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ forceFresh: true, volume: 77 }))
  })

  it('notes engines it could not restart', async () => {
    m.instances = [{ pid: 1, screen: 'A', wallpaperPath: '/x', split: true, span: null }, { pid: 2, screen: 'B', wallpaperPath: '/unknown', split: false, span: null }]
    const report = await diag.collectDiagnostics(1)
    expect(report).toContain('A: not restarted (split screen)')
    expect(report).toContain('B: not restarted (not in the library)')
  })

  it('reports a wallpaper that does not start again and goes on with the next screen', async () => {
    m.instances = [
      { pid: 1, screen: 'DP-1', wallpaperPath: '/lib/1', split: false, span: null },
      { pid: 2, screen: 'DP-2', wallpaperPath: '/lib/1', split: false, span: null }
    ]
    m.apply.mockImplementationOnce(async () => {
      m.exitCb!({ screen: 'DP-1', phase: 'launch', crashed: true, description: 'SIGSEGV', wallpaperPath: '/lib/1', log: ['bye'] })
      throw new Error('boom')
    })
    const report = await diag.collectDiagnostics(1)
    expect(report).toContain('DP-1: launch failed: boom')
    expect(report).toContain('Engine output: DP-1 (last lines before it exited)')
    expect(m.apply.mock.calls[1][1]).toMatchObject({ screen: 'DP-2' })
    expect(m.setStats).toHaveBeenLastCalledWith(false)
  })

  it('suspects a missing GPU driver when the renderer is not logged', async () => {
    m.instances = [{ pid: 1, screen: 'DP-1', wallpaperPath: '/lib/1', split: false, span: null }]
    m.histories = [{ screen: 'DP-1', wallpaperPath: '/lib/1', pid: 1, startedAt: 0, lines: ['libEGL warning: failed to create dri2 screen'] }]
    const report = await diag.collectDiagnostics(1)
    expect(report).toContain('Renderer: not logged')
    expect(report).toContain('SUSPECT: Mesa could not open the GPU driver')
  })

  it('lists wallpapers marked as crashed, the newest first', async () => {
    m.instances = [{ pid: 1, screen: 'DP-1', wallpaperPath: '/lib/1', split: false, span: null }]
    m.wallpapers = [
      { id: '1', title: 'Old', type: 'scene', localPath: '/lib/1', compat: { freshLaunch: 'crash', lastCrash: { at: 1000, phase: 'launch', screen: 'DP-1', log: ['x'] } } },
      { id: '2', title: 'New', type: 'video', compat: { freshLaunch: 'crash', lastCrash: { at: 2000, phase: 'launch', screen: 'DP-1', log: ['y'] } } },
      { id: '3', title: 'Fine', type: 'video' }
    ]
    const report = await diag.collectDiagnostics(1)
    expect(report).toContain('2 flagged of 3')
    expect(report.indexOf('### 2 New')).toBeLessThan(report.indexOf('### 1 Old'))
  })

  it('hides the home folder and the user name', async () => {
    m.instances = [{ pid: 1, screen: 'DP-1', wallpaperPath: `${os.homedir()}/lib/1`, split: false, span: null }]
    m.histories = [{ screen: 'DP-1', wallpaperPath: `${os.homedir()}/lib/1`, pid: 1, startedAt: 0, lines: [`opened ${os.homedir()}/file`] }]
    const report = await diag.collectDiagnostics(1)
    expect(report).not.toContain(os.homedir())
  })

  it('adds the Flatpak details inside a Flatpak', async () => {
    m.flatpak = true
    m.instances = [{ pid: 1, screen: 'DP-1', wallpaperPath: '/lib/1', split: false, span: null }]
    const report = await diag.collectDiagnostics(1)
    expect(report).toContain('Flatpak app path: /app')
    expect(report).toContain('Flatpak runtimes and GL extensions')
  })
})

describe('a diagnostics run for one wallpaper', () => {
  const target = { wallpaperId: '1', screen: 'DP-1' }

  it('keeps its screen from being paused with a playlist until the wallpaper is back', async () => {
    await diag.collectDiagnostics(0.02, target)
    expect(m.keep).toHaveBeenCalledWith('DP-1')
    expect(m.release.mock.invocationCallOrder[0]).toBeGreaterThan(m.stopDisplay.mock.invocationCallOrder[0])
  })

  it('launches it, collects the output and puts the previous wallpaper back', async () => {
    m.wallpapers = [
      { id: '1', title: 'Target', type: 'scene', localPath: '/lib/1' },
      { id: '2', title: 'Before', type: 'scene', localPath: '/lib/2' }
    ]
    m.instances = [{ pid: 5, screen: 'DP-1', wallpaperPath: '/lib/2', split: false, span: null }]
    m.histories = [{ screen: 'DP-1', wallpaperPath: '/lib/1', pid: 6, startedAt: 0, lines: ['hello'] }]
    const resume = vi.fn<() => void>()
    m.playback = [{ isPlaying: true, screen: '*' }, { isPlaying: true, screen: 'HDMI-1' }, { isPlaying: false, screen: 'DP-1' }]
    m.suspend.mockReturnValue(resume)
    const report = await diag.collectDiagnostics(0.02, target)
    expect(report).toContain('Launched "Target" (1) on DP-1')
    expect(report).toContain('Engine output: DP-1 (pid 6)')
    expect(m.apply).toHaveBeenCalledTimes(1)
    expect(m.show).toHaveBeenCalledWith(expect.objectContaining({ id: '2' }), 'DP-1', { forceFresh: true, volume: 77 })
    expect(m.suspend).toHaveBeenCalledTimes(1)
    expect(resume).toHaveBeenCalled()
  })

  it('stops the screen afterwards when nothing was playing before', async () => {
    await diag.collectDiagnostics(0.02, target)
    expect(m.stopDisplay).toHaveBeenCalledWith('DP-1')
  })

  it('reports a launch that fails, and an engine that exits', async () => {
    m.apply.mockRejectedValueOnce(new Error('no engine'))
    let report = await diag.collectDiagnostics(0.02, target)
    expect(report).toContain('launch failed: no engine')

    m.apply.mockImplementationOnce(async () => {
      m.exitCb!({ screen: 'DP-1', phase: 'launch', crashed: true, description: 'SIGSEGV', wallpaperPath: '/lib/1', log: ['bye'] })
      m.exitCb!({ screen: 'OTHER', phase: 'launch', crashed: false, description: 'x', wallpaperPath: '', log: [] })
    })
    report = await diag.collectDiagnostics(0.02, target)
    expect(report).toContain('the engine exited (launch, crashed): SIGSEGV')
    expect(report).toContain('last lines before it exited')
  })

  it('brings a split screen and a span back', async () => {
    m.instances = [{ pid: 5, screen: 'DP-1', wallpaperPath: '/x', split: true, span: null }]
    await diag.collectDiagnostics(0.02, target)
    expect(m.split).toHaveBeenCalledWith('DP-1')

    m.instances = [{ pid: 5, screen: 'DP-1', wallpaperPath: '/lib/1', split: false, span: ['DP-1', 'DP-2'] }]
    await diag.collectDiagnostics(0.02, target)
    expect(m.span).toHaveBeenCalledWith(expect.objectContaining({ id: '1' }), ['DP-1', 'DP-2'], { forceFresh: true, volume: 77 })
    expect(m.stopDisplay).not.toHaveBeenCalled()
  })

  it('notes a wallpaper it cannot bring back', async () => {
    m.instances = [{ pid: 5, screen: 'DP-1', wallpaperPath: '/x', split: false, span: null }]
    expect(await diag.collectDiagnostics(0.02, target)).toContain('DP-1: what was playing is not in the library')
  })

  it('refuses what would only change the background of the desktop', async () => {
    m.wallpapers = [{ id: '1', title: 'App', type: 'application', localPath: '/lib/1' }]
    await expect(diag.collectDiagnostics(1, target)).rejects.toThrow(/not played by the engine/)
    m.installed = false
    await expect(diag.collectDiagnostics(1, target)).rejects.toThrow('lwe.notInstalled')
    expect(m.apply).not.toHaveBeenCalled()
  })

  it('refuses an unknown wallpaper', async () => {
    await expect(diag.collectDiagnostics(1, { wallpaperId: 'nope', screen: 'DP-1' })).rejects.toThrow(/not in the library/)
  })

  it('notes a previous wallpaper that cannot come back', async () => {
    m.wallpapers = [{ id: '1', title: 'T', type: 'scene', localPath: '/lib/1' }, { id: '2', title: 'B', type: 'scene', localPath: '/lib/2' }]
    m.instances = [{ pid: 5, screen: 'DP-1', wallpaperPath: '/lib/2', split: false, span: null }]
    m.show.mockRejectedValueOnce(new Error('gone'))
    const report = await diag.collectDiagnostics(0.02, target)
    expect(report).toContain('could not restore the previous wallpaper: gone')
  })
})
