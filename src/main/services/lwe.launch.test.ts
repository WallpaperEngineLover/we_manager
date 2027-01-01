import { EventEmitter } from 'events'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { setTimeout as sleep } from 'timers/promises'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  runtime: '',
  help: '--control-file --screen-root',
  spawned: [] as { file: string; args: string[]; options: Record<string, unknown>; child: unknown }[],
  nextPid: 91_000_000,
  signals: [] as { pid: number; signal: string | number }[],
  dead: new Set<number>(),
  listening: true,
  cannotStart: vi.fn<() => void>()
}))

vi.mock('electron', () => ({ app: { getPath: () => '/tmp' } }))
vi.mock('../utils/signalHandlers', () => ({ catchesSignal: () => h.listening }))
vi.mock('child_process', async (importOriginal) => {
  const { EventEmitter: Emitter } = await import('events')
  class FakeChild extends Emitter {
    pid = h.nextPid++
    exitCode: number | null = null
    signalCode: string | null = null
    stdout = new Emitter()
    stderr = new Emitter()
    unref(): void {}
    kill(): void {}
  }
  return {
    ...(await importOriginal<typeof import('child_process')>()),
    execFileSync: () => h.help,
    spawn: (file: string, args: string[], options: Record<string, unknown>) => {
      const child = new FakeChild()
      h.spawned.push({ file, args, options, child })
      return child
    }
  }
})
vi.mock('../utils/platform', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/platform')>()
  return {
    ...actual,
    sessionEnv: () => ({ ...actual.sessionEnv(), runtimeDir: h.runtime }),
    getScreenGeometry: () => '0x0x1920x1080',
    getConnectedScreens: () => ['DP-1', 'HDMI-A-1'],
    getMirroredScreens: () => [],
    isWaylandSession: () => false
  }
})
vi.mock('../utils/xdg', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/xdg')>()),
  runtimeDir: () => h.runtime
}))
vi.mock('./lwe-binary', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./lwe-binary')>()),
  notePrebuiltCannotStart: h.cannotStart
}))
vi.mock('./config.service', () => ({
  getConfiguredWorkshopPath: () => null,
  getLweRepoUrl: () => null,
  getLweRepoBranch: () => null,
  getLweCmakeArgs: () => null,
  getAudioScreen: () => null,
  getAmbientVolume: () => null,
  getEngineLeds: () => ({ enabled: false, server: '127.0.0.1:6742', brightness: 100, boost: true, reduceFps: false, scene: true, video: true, sourceMonitor: '' }),
  getFullscreenPauseIgnore: () => [],
  getDefaultAudioSensitivity: () => 1,
  getDefaultWallpaperVolume: () => 15,
  getDisablePuppetAnimation: () => false,
  getScriptLimits: () => false,
  getFreshProcessOnPathChange: () => false,
  getLoader: () => ({ textures: true, shaders: true, threads: 0 }),
  getDisabledScreens: () => [],
  getDisplayMode: () => 'per-screen'
}))

type Fake = EventEmitter & { pid: number; exitCode: number | null; stdout: EventEmitter; stderr: EventEmitter }

async function boot() {
  vi.resetModules()
  return { ...(await import('./lwe-instances')), ...(await import('./lwe-launch')) }
}

function lastChild(): Fake {
  return h.spawned.at(-1)!.child as Fake
}

function exitWith(child: Fake, code: number | null, signal: string | null = null): void {
  child.exitCode = code
  child.emit('exit', code, signal)
}

async function begin(
  service: Awaited<ReturnType<typeof boot>>,
  wallpaper: string,
  options: Parameters<Awaited<ReturnType<typeof boot>>['launchLweAsync']>[1] = {}
): Promise<{ pending: Promise<void> }> {
  const pending = service.launchLweAsync(wallpaper, options)
  pending.catch(() => {})
  await vi.advanceTimersByTimeAsync(0)
  return { pending }
}

async function startFor(
  service: Awaited<ReturnType<typeof boot>>,
  wallpaper: string,
  options: Parameters<Awaited<ReturnType<typeof boot>>['launchLweAsync']>[1] = {}
): Promise<void> {
  const pending = service.launchLweAsync(wallpaper, options)
  await vi.advanceTimersByTimeAsync(2000)
  await pending
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] })
  h.runtime = fs.mkdtempSync(path.join(os.tmpdir(), 'wem-launch-'))
  h.help = '--control-file --screen-root'
  h.spawned = []
  h.signals = []
  h.dead = new Set()
  h.listening = true
  h.cannotStart.mockClear()
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(process, 'kill').mockImplementation(((pid: number, signal?: string | number) => {
    if (signal === 0 || signal === undefined) {
      if (h.dead.has(pid)) throw Object.assign(new Error('ESRCH'), { code: 'ESRCH' })
      return true
    }
    h.signals.push({ pid, signal })
    if (signal === 'SIGTERM' || signal === 'SIGKILL') h.dead.add(pid)
    return true
  }) as typeof process.kill)
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  fs.rmSync(h.runtime, { recursive: true, force: true })
})

describe('launchLweAsync', () => {
  it('spawns the engine through env, tracks it and resolves after two quiet seconds', async () => {
    const service = await boot()
    const launched = vi.fn<() => void>()
    service.onLweLaunched(launched)
    const { pending } = await begin(service, '/w/a', { screen: 'DP-1', fps: 30 })
    await vi.advanceTimersByTimeAsync(1999)
    expect(launched).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await pending

    expect(h.spawned).toHaveLength(1)
    const { file, args: [, , , program, ...args], options } = h.spawned[0]
    expect([file, program]).toEqual(['bash', 'env'])
    expect(options).toEqual({ stdio: ['ignore', 'pipe', 'pipe'], detached: true })
    const controlFile = path.join(h.runtime, 'lwe-control-DP-1')
    expect(args.slice(-8)).toEqual([
      'linux-wallpaperengine', '--control-file', controlFile, '--screen-root', 'DP-1', '--fps', '30', '/w/a'
    ])
    expect(args).toContain(`XDG_RUNTIME_DIR=${h.runtime}`)
    expect(launched).toHaveBeenCalledTimes(1)

    const running = service.getRunningInstances()
    expect(running).toHaveLength(1)
    expect(running[0]).toMatchObject({ screen: 'DP-1', wallpaperPath: '/w/a', split: false, span: null, pid: lastChild().pid })
    const saved = JSON.parse(fs.readFileSync(path.join(h.runtime, 'lwe-instances.json'), 'utf8'))
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({ screen: 'DP-1', pid: lastChild().pid, wallpaperPath: '/w/a', controlFile, sandbox: null, hostPid: null })
  })

  it('keeps what the engine prints and picks up the renderer line', async () => {
    const service = await boot()
    const { pending } = await begin(service, '/w/a', { screen: 'DP-1' })
    lastChild().stdout.emit('data', Buffer.from('  first line\nOpenGL renderer: Radeon RX 9070\n'))
    lastChild().stderr.emit('data', Buffer.from('warning here'))
    lastChild().stdout.emit('data', Buffer.from('   \n'))
    await vi.advanceTimersByTimeAsync(2000)
    await pending

    expect(service.getEngineRenderer()).toBe('Radeon RX 9070')
    expect(service.getEngineHistory()[0].lines).toEqual(['first line', 'OpenGL renderer: Radeon RX 9070', 'warning here'])
  })

  it('keeps only the newest 60 lines for the crash report', async () => {
    const service = await boot()
    const exits: { log: string[] }[] = []
    service.onLweExit((info) => exits.push(info))
    const { pending } = await begin(service, '/w/a', { screen: 'DP-1' })
    const lines = Array.from({ length: 80 }, (_, i) => `line ${i}`)
    lastChild().stdout.emit('data', Buffer.from(lines.join('\n')))
    exitWith(lastChild(), 1)
    await expect(pending).rejects.toThrow('linux-wallpaperengine failed: line 77\nline 78\nline 79')
    expect(exits[0].log).toHaveLength(60)
    expect(exits[0].log[0]).toBe('line 20')
  })

  it('rejects when the engine crashes during start and reports the exit', async () => {
    const service = await boot()
    const exits: Parameters<Parameters<typeof service.onLweExit>[0]>[0][] = []
    service.onLweExit((info) => exits.push(info))
    const { pending } = await begin(service, '/w/a', { screen: 'DP-1' })
    exitWith(lastChild(), null, 'SIGSEGV')
    await expect(pending).rejects.toThrow('linux-wallpaperengine failed: killed by SIGSEGV')
    expect(h.cannotStart).not.toHaveBeenCalled()
    expect(service.getRunningInstances()).toEqual([])
    expect(fs.existsSync(path.join(h.runtime, 'lwe-instances.json'))).toBe(false)
    expect(exits).toHaveLength(1)
    expect(exits[0]).toMatchObject({ screen: 'DP-1', wallpaperPath: '/w/a', crashed: true, phase: 'launch', description: 'killed by SIGSEGV' })
  })

  it.each([126, 127])('does not blame the wallpaper when the engine itself cannot start (exit %i)', async (code) => {
    const service = await boot()
    const exits: unknown[] = []
    service.onLweExit((info) => exits.push(info))
    const { pending } = await begin(service, '/w/a', { screen: 'DP-1' })
    exitWith(lastChild(), code)
    const failure = await pending.catch((err: Error) => err)
    expect(failure?.constructor.name).toBe('EngineStartError')
    expect(failure?.message).toContain(`exit code ${code}`)
    expect(h.cannotStart).toHaveBeenCalledOnce()
    expect(exits).toEqual([expect.objectContaining({ crashed: false, screen: 'DP-1' })])
    expect(service.getRunningInstances()).toEqual([])
  })

  it('reports a switch the engine could not make, once, and nothing that fails later', async () => {
    const service = await boot()
    const exits: { phase: string; crashed: boolean; wallpaperPath: string }[] = []
    service.onLweExit((info) => exits.push(info))
    await startFor(service, '/w/a', { screen: 'DP-1' })
    lastChild().stderr.emit('data', Buffer.from('Hotswap failed for screen DP-1: a reload\n'))
    expect(exits).toEqual([])
    await service.launchLweAsync('/w/b', { screen: 'DP-1' })
    lastChild().stderr.emit('data', Buffer.from('Hotswap failed, invalid wallpaper at /w/earlier\n'))
    expect(exits).toEqual([])
    lastChild().stderr.emit('data', Buffer.from('Hotswap failed, invalid wallpaper at /w/b\n'))
    lastChild().stderr.emit('data', Buffer.from('Hotswap failed for screen HDMI-A-1: x\n'))
    expect(exits).toEqual([expect.objectContaining({ phase: 'hotswap', crashed: true, wallpaperPath: '/w/b' })])
    await service.launchLweAsync('/w/c', { screen: 'DP-1' })
    await vi.advanceTimersByTimeAsync(30_000)
    lastChild().stderr.emit('data', Buffer.from('Hotswap failed for screen DP-1: a reload\n'))
    expect(exits).toHaveLength(1)
  })

  it('treats a clean early exit as a finished launch', async () => {
    const service = await boot()
    const exits: { crashed: boolean; description: string }[] = []
    service.onLweExit((info) => exits.push(info))
    const { pending } = await begin(service, '/w/a', { screen: 'DP-1' })
    exitWith(lastChild(), 0)
    await expect(pending).resolves.toBeUndefined()
    expect(exits).toEqual([expect.objectContaining({ crashed: false, description: 'exit code 0' })])
    await vi.advanceTimersByTimeAsync(3000)
    expect(service.getRunningInstances()).toEqual([])
  })

  it('rejects with the spawn error and forgets the engine', async () => {
    const service = await boot()
    const { pending } = await begin(service, '/w/a', { screen: 'DP-1' })
    lastChild().emit('error', new Error('spawn env ENOENT'))
    await expect(pending).rejects.toThrow('spawn env ENOENT')
    expect(service.getRunningInstances()).toEqual([])
  })

  it('does not report an exit after it was stopped on purpose', async () => {
    const service = await boot()
    const exits: unknown[] = []
    service.onLweExit((info) => exits.push(info))
    await startFor(service, '/w/a', { screen: 'DP-1' })
    const child = lastChild()
    await service.stopLwe('DP-1')
    expect(h.signals).toEqual([{ pid: child.pid, signal: 'SIGTERM' }])
    exitWith(child, null, 'SIGTERM')
    expect(exits).toEqual([])
    expect(service.isLweRunning('DP-1')).toBe(false)
  })

  it('reports a runtime crash of a running engine', async () => {
    const service = await boot()
    const exits: { phase: string; crashed: boolean }[] = []
    service.onLweExit((info) => exits.push(info))
    await startFor(service, '/w/a', { screen: 'DP-1' })
    await vi.advanceTimersByTimeAsync(30_000)
    exitWith(lastChild(), 139)
    expect(exits).toEqual([expect.objectContaining({ phase: 'runtime', crashed: true })])
    expect(service.isLweRunning()).toBe(false)
  })

  it('hotswaps a running engine of the same kind instead of spawning again', async () => {
    const service = await boot()
    await startFor(service, '/w/a', { screen: 'DP-1' })
    const pid = lastChild().pid
    await service.launchLweAsync('/w/b', { screen: 'DP-1' })
    expect(h.spawned).toHaveLength(1)
    expect(h.signals).toEqual([{ pid, signal: 'SIGUSR1' }])
    const lines = fs.readFileSync(path.join(h.runtime, 'lwe-control-DP-1'), 'utf8').split('\n')
    expect(lines[0]).toBe('path=/w/b')
    expect(service.getRunningInstances()[0]).toMatchObject({ wallpaperPath: '/w/b' })
    expect(service.getRunningInstances()[0].swappedAt).not.toBeNull()
  })

  it('sends a new FPS limit without loading the wallpaper again', async () => {
    const service = await boot()
    const { hotswapLweSettings } = await import('./lwe-hotswap')
    await startFor(service, '/w/a', { screen: 'DP-1' })
    expect(await hotswapLweSettings({ fps: 24 }, { wallpaperPath: '/w/a' })).toBe(true)
    expect(fs.readFileSync(path.join(h.runtime, 'lwe-control-DP-1'), 'utf8')).toBe('fps=24\n')
    const { liveInstances } = await import('./lwe-instances')
    liveInstances()[0].split = true
    expect(await hotswapLweSettings({ fps: 30 }, { wallpaperPath: '/w/a' })).toBe(false)
    const sent = hotswapLweSettings({ fps: 30 }, { screens: ['DP-1'] })
    await vi.advanceTimersByTimeAsync(2000)
    expect(await sent).toBe(true)
    expect(fs.readFileSync(path.join(h.runtime, 'lwe-control-DP-1'), 'utf8')).toBe('screen=DP-1#1\nfps=30\n')
  })

  it('restarts the engine when a launch only setting differs', async () => {
    const service = await boot()
    await startFor(service, '/w/a', { screen: 'DP-1' })
    const first = lastChild()
    const pending = service.launchLweAsync('/w/b', { screen: 'DP-1', customArgs: '--x' })
    await vi.advanceTimersByTimeAsync(2000)
    await pending
    expect(h.spawned).toHaveLength(2)
    expect(h.signals[0]).toEqual({ pid: first.pid, signal: 'SIGTERM' })
    expect(h.spawned[1].args.at(-2)).toBe('--x')
  })

  it('starts only the newest of several launches that wait for the same engine to stop', async () => {
    const service = await boot()
    await startFor(service, '/w/a', { screen: 'DP-1' })
    const launches = [
      service.launchLweAsync('/w/b', { screen: 'DP-1', customArgs: '--x' }),
      service.launchLweAsync('/w/c', { screen: 'DP-1', customArgs: '--x' }),
      service.launchLweAsync('/w/d', { screen: 'HDMI-A-1' })
    ]
    await vi.advanceTimersByTimeAsync(5000)
    await Promise.all(launches)
    expect(h.spawned.map((s) => s.args.at(-1))).toEqual(expect.arrayContaining(['/w/a', '/w/c', '/w/d']))
    expect(h.spawned).toHaveLength(3)
    expect(service.getRunningInstances().map((i) => [i.screen, i.wallpaperPath]).sort()).toEqual([['DP-1', '/w/c'], ['HDMI-A-1', '/w/d']])
  })

  it('does not hand a new wallpaper to an engine that is being stopped', async () => {
    const service = await boot()
    await startFor(service, '/w/a', { screen: 'DP-1' })
    const old = lastChild().pid
    const signals: (string | number)[] = []
    let gone = false
    vi.mocked(process.kill).mockImplementation(((pid: number, signal?: string | number) => {
      if (signal) signals.push(signal)
      else if (pid === old && gone) throw Object.assign(new Error('ESRCH'), { code: 'ESRCH' })
      return true
    }) as typeof process.kill)
    const first = service.launchLweAsync('/w/b', { screen: 'DP-1', customArgs: '--x' })
    await sleep(5)
    expect(signals).toEqual(['SIGTERM'])
    const second = service.launchLweAsync('/w/c', { screen: 'DP-1' })
    await sleep(5)
    gone = true
    while (h.spawned.length < 2) await sleep(1)
    await vi.advanceTimersByTimeAsync(2000)
    await Promise.all([first, second])
    expect(signals).not.toContain('SIGUSR1')
    expect(service.getRunningInstances().map((i) => i.wallpaperPath)).toEqual(['/w/c'])
  })

  it('keeps the control file of the next engine when a second stop ends later', async () => {
    const service = await boot()
    await startFor(service, '/w/a', { screen: 'DP-1' })
    const old = lastChild().pid
    let checks: boolean[] | null = null
    vi.mocked(process.kill).mockImplementation(((pid: number, signal?: string | number) => {
      if (!signal && pid === old && checks && !checks.shift()) throw Object.assign(new Error('ESRCH'), { code: 'ESRCH' })
      return true
    }) as typeof process.kill)
    const launch = service.launchLweAsync('/w/b', { screen: 'DP-1', customArgs: '--x' })
    await sleep(5)
    const stop = service.stopLwe('DP-1')
    await sleep(10)
    // the launch looks first and finds it gone, the other stop only one look later
    checks = [false, true]
    while (h.spawned.length < 2) await sleep(1)
    const controlFile = service.controlFileFor('DP-1')
    fs.writeFileSync(controlFile, 'volume=1\n')
    await stop
    await vi.advanceTimersByTimeAsync(2000)
    await launch
    expect(fs.existsSync(controlFile)).toBe(true)
    expect(service.getRunningInstances().map((i) => i.wallpaperPath)).toEqual(['/w/b'])
  })

  it('leaves the engine of a later launch alone when its own switch came too late', async () => {
    const service = await boot()
    const { hotswapLweSettings } = await import('./lwe-hotswap')
    await startFor(service, '/w/a', { screen: 'DP-1' })
    await hotswapLweSettings({ volume: 5 })
    const launches = [
      // waits until the engine has read the volume, by then the next launch has replaced it
      service.launchLweAsync('/w/b', { screen: 'DP-1' }),
      service.launchLweAsync('/w/c', { screen: 'DP-1', customArgs: '--x' })
    ]
    await vi.advanceTimersByTimeAsync(5000)
    await Promise.all(launches)
    expect(h.spawned).toHaveLength(2)
    expect(service.getRunningInstances().map((i) => i.wallpaperPath)).toEqual(['/w/c'])
  })

  it('gives way to a later launch on all screens', async () => {
    const service = await boot()
    await startFor(service, '/w/a', { screen: 'DP-1' })
    const launches = [
      service.launchLweAsync('/w/b', { screen: 'DP-1', customArgs: '--x' }),
      service.launchLweAsync('/w/c', { screen: '*' })
    ]
    await vi.advanceTimersByTimeAsync(5000)
    await Promise.all(launches)
    expect(service.getRunningInstances().map((i) => [i.screen, i.wallpaperPath])).toEqual([['*', '/w/c']])
  })

  it('stops an all-screens engine before a per-screen one and the other way round', async () => {
    const service = await boot()
    await startFor(service, '/w/a', { screen: '*' })
    const all = lastChild()
    await startFor(service, '/w/b', { screen: 'DP-1' })
    expect(h.signals).toContainEqual({ pid: all.pid, signal: 'SIGTERM' })
    expect(service.getRunningInstances().map((i) => i.screen)).toEqual(['DP-1'])
  })

  it('stops the engine of a group that covers the screen it is about to draw on', async () => {
    const service = await boot()
    await startFor(service, '/w/a', { screen: 'DP-1', span: ['DP-1', 'HDMI-A-1'] })
    const group = lastChild()
    await startFor(service, '/w/b', { screen: 'HDMI-A-1' })
    expect(h.signals).toContainEqual({ pid: group.pid, signal: 'SIGTERM' })
    expect(service.getRunningInstances().map((i) => [i.screen, i.span])).toEqual([['HDMI-A-1', null]])
  })

  it('sends the x-ray mode once the engine has been up for two seconds', async () => {
    const service = await boot()
    await startFor(service, '/w/a', { screen: 'DP-1', xrayMode: 'full' })
    await vi.advanceTimersByTimeAsync(0)
    expect(fs.readFileSync(path.join(h.runtime, 'lwe-control-DP-1'), 'utf8')).toBe('xray=on\n')
    expect(h.signals).toEqual([{ pid: lastChild().pid, signal: 'SIGUSR1' }])
  })

  it('refuses to start once launches are blocked', async () => {
    const service = await boot()
    service.blockLaunches()
    await expect(service.launchLweAsync('/w/a', {})).rejects.toThrow('quitting')
    expect(h.spawned).toEqual([])
  })

  it('adopts engines written by an earlier run and drops dead ones', async () => {
    const service0 = await boot()
    await startFor(service0, '/w/a', { screen: 'DP-1' })
    const pid = lastChild().pid
    const fresh = await boot()
    expect(fresh.getRunningInstances().map((i) => i.pid)).toEqual([pid])
    h.dead.add(pid)
    const again = await boot()
    expect(again.getRunningInstances()).toEqual([])
  })
})

async function booted(help = '--control-file --screen-root --pause-file') {
  h.help = help
  return { ...(await boot()), ...(await import('./lwe-hotswap')) }
}

const inRuntime = (name: string): string => path.join(h.runtime, name)

describe('the pause file', () => {
  it('is handed to an engine that knows it, without the state of the engine before', async () => {
    const service = await booted()
    fs.writeFileSync(inRuntime('lwe-control-DP-1.pause'), 'on\n')
    await startFor(service, '/w/a', { screen: 'DP-1' })

    const { args } = h.spawned.at(-1)!
    expect(args[args.indexOf('--pause-file') + 1]).toBe(inRuntime('lwe-control-DP-1.pause'))
    expect(fs.existsSync(inRuntime('lwe-control-DP-1.pause'))).toBe(false)
    const saved = JSON.parse(fs.readFileSync(inRuntime('lwe-instances.json'), 'utf8'))
    expect(saved[0].pauseFile).toBe(inRuntime('lwe-control-DP-1.pause'))

    fs.writeFileSync(inRuntime('lwe-control-DP-1.pause'), 'on\n')
    await service.stopLwe('DP-1')
    expect(fs.existsSync(inRuntime('lwe-control-DP-1.pause'))).toBe(false)
  })

  it('is left out for an engine that only knows lock-pause', async () => {
    const service = await booted('--control-file --screen-root lock-pause=on|off')
    await startFor(service, '/w/a', { screen: 'DP-1' })
    expect(h.spawned.at(-1)!.args).not.toContain('--pause-file')
  })
})

describe('an engine that is still loading', () => {
  it('gets a setting only once it listens, in the order asked', async () => {
    const service = await booted()
    await startFor(service, '/w/a', { screen: 'DP-1' })
    h.listening = false

    const sent = service.hotswapLweSettings({ volume: 7 })
    await vi.advanceTimersByTimeAsync(0)
    expect(h.signals).toEqual([])

    h.listening = true
    await vi.advanceTimersByTimeAsync(1000)
    expect(await sent).toBe(true)
    expect(fs.readFileSync(inRuntime('lwe-control-DP-1'), 'utf8')).toBe('volume=7\n')
    expect(h.signals.map((s) => s.signal)).toEqual(['SIGUSR1'])
  })

  it('gets only the last values of what was changed again meanwhile', async () => {
    const service = await booted()
    await startFor(service, '/w/a', { screen: 'DP-1' })
    h.listening = false

    const sent = [1, 2, 3].map((volume) => service.hotswapLweSettings({ volume }))
    h.listening = true
    await vi.advanceTimersByTimeAsync(1000)

    expect(await Promise.all(sent)).toEqual([true, true, true])
    expect(h.signals).toHaveLength(1)
    expect(fs.readFileSync(inRuntime('lwe-control-DP-1'), 'utf8')).toBe('volume=3\n')
  })

  it('is replaced by a new wallpaper rather than signalled', async () => {
    const service = await booted()
    await startFor(service, '/w/a', { screen: 'DP-1' })
    h.listening = false

    await startFor(service, '/w/b', { screen: 'DP-1' })

    expect(h.spawned).toHaveLength(2)
    expect(h.signals.map((s) => s.signal)).not.toContain('SIGUSR1')
  })
})

describe('a wallpaper prepared ahead of its switch', () => {
  async function prepare(options: Parameters<Awaited<ReturnType<typeof boot>>['launchLweAsync']>[1]) {
    const service = await booted('--control-file --screen-root prepare=<path>')
    await startFor(service, '/w/a', { screen: 'DP-1', customArgs: options?.customArgs })
    const sent = await service.prepareLweWallpaper('/w/b', ['DP-1'], async () => options ?? {})
    return { sent, asked: fs.existsSync(inRuntime('lwe-control-DP-1')) && fs.readFileSync(inRuntime('lwe-control-DP-1'), 'utf8') }
  }

  it('is built by an engine that will take the switch', async () => {
    expect(await prepare({})).toEqual({ sent: true, asked: 'prepare=/w/b\n' })
  })

  it('is not built when its custom arguments bring a new engine, also over one with the same arguments', async () => {
    expect(await prepare({ customArgs: '--foo' })).toEqual({ sent: false, asked: false })
    expect(h.signals).toEqual([])
  })

  it('is not built when it needs a fresh launch', async () => {
    expect(await prepare({ forceFresh: true })).toEqual({ sent: false, asked: false })
    expect(h.signals).toEqual([])
  })
})

describe('an engine paused behind a window', () => {
  const control = (): string => fs.readFileSync(inRuntime('lwe-control-DP-1'), 'utf8')

  async function send(service: Awaited<ReturnType<typeof booted>>, options: Parameters<typeof service.hotswapLweSettings>[0]) {
    const sent = service.hotswapLweSettings(options)
    await vi.advanceTimersByTimeAsync(1000)
    expect(await sent).toBe(true)
  }

  it('finds the wallpaper switch and what was changed after it', async () => {
    const service = await booted()
    await startFor(service, '/w/a', { screen: 'DP-1' })
    await send(service, { path: '/w/b', volume: 5 })
    await send(service, { volume: 7 })
    await send(service, { volume: 9 })
    await send(service, { speed: 2 })
    // atime is what the app looks at, a look of our own must come last
    expect(control()).toBe('path=/w/b\nvolume=9\nspeed=2\n')
  })

  it('is not told again what it has read', async () => {
    const service = await booted()
    await startFor(service, '/w/a', { screen: 'DP-1' })
    await send(service, { path: '/w/b' })
    control()
    await send(service, { volume: 7 })
    expect(control()).toBe('volume=7\n')
  })
})

describe('mergeRequests', () => {
  it('keeps the settings of the previous wallpaper off the next one', async () => {
    const { mergeRequests } = await booted()
    expect(mergeRequests(
      ['path=/w/a', 'layers=1', 'disable-object=3', 'property=x=1', 'flip=on', 'ambient-volume=4', 'volume=1'],
      ['path=/w/b', 'volume=2']
    )).toEqual(['ambient-volume=4', 'path=/w/b', 'volume=2'])
  })

  it('replaces a list as a whole and a property by its id', async () => {
    const { mergeRequests } = await booted()
    expect(mergeRequests(
      ['path=/w/a', 'layers=1', 'disable-object=3', 'effects=1', 'property=x=a=b', 'property=y=1'],
      ['layers=1', 'property=x=c']
    )).toEqual(['path=/w/a', 'effects=1', 'property=y=1', 'layers=1', 'property=x=c'])
  })
})
