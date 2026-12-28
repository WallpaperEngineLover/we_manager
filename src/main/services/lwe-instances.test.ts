import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  runtime: '',
  flatpak: false,
  flatpakId: 'run-1' as string | null,
  lweCmd: true,
  hostCmd: '/usr/bin/linux-wallpaperengine' as string | null | undefined,
  hostKilled: [] as [number, string][],
  exec: vi.fn<(file: string, args: string[]) => Promise<{ stdout: string }>>(),
  inputSupported: true
}))

vi.mock('../utils/xdg', () => ({ runtimeDir: () => m.runtime }))
vi.mock('../utils/flatpak', () => ({
  flatpakInstanceId: () => m.flatpakId,
  hostCommand: (c: string, a: string[]) => [c, a],
  hostProcessCommandLine: () => m.hostCmd,
  hostProcessCommandLineAsync: () => Promise.resolve(m.hostCmd),
  isFlatpak: () => m.flatpak,
  killHostProcess: (pid: number, sig: string) => m.hostKilled.push([pid, sig])
}))
vi.mock('../utils/engineProcess', () => ({ LWE_PROCESS_PATTERN: 'lwe', isLweCommandLine: () => m.lweCmd }))
vi.mock('../i18n', () => ({ t: (k: string, p?: Record<string, unknown>) => (p ? `${k} ${JSON.stringify(p)}` : k) }))
vi.mock('timers/promises', () => ({ setTimeout: () => new Promise((r) => setImmediate(r)) }))
vi.mock('../utils/exec', () => ({ execFileAsync: (...a: Parameters<typeof m.exec>) => m.exec(...a) }))
vi.mock('./lwe-args', () => ({ ALL_SCREENS: '*' }))
vi.mock('./lwe-features', () => ({ supportsInputFile: () => m.inputSupported }))

let svc: typeof import('./lwe-instances')

const DEAD_PID = 2 ** 22 + 12345
const envBefore = { ...process.env }

beforeEach(async () => {
  vi.resetModules()
  m.runtime = fs.mkdtempSync(path.join(os.tmpdir(), 'lwe-rt-'))
  m.flatpak = false
  m.flatpakId = 'run-1'
  m.lweCmd = true
  m.hostCmd = '/usr/bin/linux-wallpaperengine'
  m.hostKilled = []
  m.inputSupported = true
  process.env = { ...envBefore }
  delete process.env.FLATPAK_ID
  svc = await import('./lwe-instances')
})
afterEach(() => { process.env = { ...envBefore }; vi.useRealTimers() })

const entry = (extra: Record<string, unknown> = {}) => ({ screen: 'DP-1', pid: process.pid, wallpaperPath: '/lib/1', launchKey: 'k', startedAt: Date.now(), ...extra })
const writeEntries = (entries: unknown[]) => fs.writeFileSync(path.join(m.runtime, 'lwe-instances.json'), JSON.stringify(entries))

describe('file paths', () => {
  it('names a control and input file per screen, with a safe suffix', () => {
    expect(svc.controlFileFor('DP-1')).toBe(path.join(m.runtime, 'lwe-control-DP-1'))
    expect(svc.controlFileFor('*')).toBe(path.join(m.runtime, 'lwe-control-all'))
    expect(svc.controlFileFor('weird/name x')).toBe(path.join(m.runtime, 'lwe-control-weird_name_x'))
    expect(svc.inputFileFor('DP-1')).toBe(path.join(m.runtime, 'lwe-input-DP-1'))
    expect(svc.getControlFilePath()).toBe(path.join(m.runtime, 'lwe-control'))
  })

  it('lists the input files only when the engine supports them', () => {
    expect(svc.listInputFiles(['A', 'B']).map((f) => f.screen)).toEqual(['*', 'A', 'B'])
    m.inputSupported = false
    expect(svc.listInputFiles(['A'])).toEqual([])
  })

  it('uses the app folder of the Flatpak runtime dir when it exists', () => {
    m.flatpak = true
    process.env.FLATPAK_ID = 'org.x.App'
    expect(svc.persistentRuntimeDir()).toBe(m.runtime)
    fs.mkdirSync(path.join(m.runtime, 'app', 'org.x.App'), { recursive: true })
    expect(svc.persistentRuntimeDir()).toBe(path.join(m.runtime, 'app', 'org.x.App'))
  })
})

describe('adopting engines of an earlier run', () => {
  it('takes over a living engine and reports it as running', () => {
    writeEntries([entry({ split: true, span: ['DP-1', 'DP-2'] })])
    expect(svc.isLweRunning()).toBe(true)
    expect(svc.isLweRunning('DP-1')).toBe(true)
    expect(svc.getRunningInstances()).toMatchObject([{ screen: 'DP-1', wallpaperPath: '/lib/1', split: true, span: ['DP-1', 'DP-2'], pid: process.pid, hostPid: null }])
    expect(svc.getEngineHistory()).toMatchObject([{ screen: 'DP-1', lines: [] }])
  })

  it('ignores engines that are gone or have an invalid pid', () => {
    writeEntries([entry({ screen: 'A', pid: DEAD_PID }), entry({ screen: 'B', pid: 'x' as never })])
    expect(svc.isLweRunning()).toBe(false)
  })

  it('ignores an engine whose pid now belongs to another program', () => {
    m.lweCmd = false
    writeEntries([entry({ screen: 'C' })])
    expect(svc.getRunningInstances()).toEqual([])
  })

  it('survives a broken or missing instances file and reads the old pid file', () => {
    fs.writeFileSync(path.join(m.runtime, 'lwe-instances.json'), 'not json')
    fs.writeFileSync(path.join(m.runtime, 'lwe-pid'), String(process.pid))
    expect(svc.getRunningInstances().map((i) => i.screen)).toEqual(['*'])
    expect(fs.existsSync(path.join(m.runtime, 'lwe-pid'))).toBe(false)
  })

  it('writes the running engines down, and removes the file when none run', () => {
    writeEntries([entry()])
    svc.getRunningInstances()
    expect(JSON.parse(fs.readFileSync(path.join(m.runtime, 'lwe-instances.json'), 'utf8'))[0]).toMatchObject({ screen: 'DP-1', pid: process.pid })
    svc.instances.clear()
    svc.persistInstances()
    expect(fs.existsSync(path.join(m.runtime, 'lwe-instances.json'))).toBe(false)
  })

  it('forgets an engine that died since, when asked about it', () => {
    writeEntries([entry({ pid: process.pid })])
    expect(svc.liveInstance('DP-1')).toBeDefined()
    svc.instances.get('DP-1')!.pid = DEAD_PID
    expect(svc.liveInstance('DP-1')).toBeUndefined()
    expect(svc.getRunningInstances()).toEqual([])
  })

  it('finds the engine that spans a screen', () => {
    writeEntries([entry({ screen: 'DP-1', span: ['DP-1', 'DP-2'] })])
    expect(svc.isLweRunning('DP-2')).toBe(true)
    expect(svc.isLweRunning('HDMI-1')).toBe(false)
    expect(svc.coveredScreens({ screen: 'DP-1', span: ['DP-1', 'DP-2'] })).toEqual(['DP-1', 'DP-2'])
    expect(svc.coveredScreens({ screen: 'DP-1', span: null })).toEqual(['DP-1'])
  })

  it('polls adopted engines and reports one that left', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout'] })
    writeEntries([entry()])
    const exits: { description: string; crashed: boolean }[] = []
    svc.onLweExit((info) => exits.push(info))
    svc.getRunningInstances()
    svc.instances.get('DP-1')!.pid = DEAD_PID
    await vi.advanceTimersByTimeAsync(3100)
    expect(exits).toHaveLength(1)
    expect(exits[0].crashed).toBe(false)
    expect(svc.instances.size).toBe(0)
  })

  it('reports it also when somebody else looked first', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout'] })
    writeEntries([entry()])
    const exits: unknown[] = []
    svc.onLweExit((info) => exits.push(info))
    svc.getRunningInstances()
    svc.instances.get('DP-1')!.pid = DEAD_PID
    expect(svc.isLweRunning()).toBe(false)
    await vi.advanceTimersByTimeAsync(3100)
    expect(exits).toHaveLength(1)
    expect(svc.instances.size).toBe(0)
  })

  it('does not report an engine that was stopped on purpose', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout'] })
    writeEntries([entry()])
    const exits: unknown[] = []
    svc.onLweExit((info) => exits.push(info))
    svc.getRunningInstances()
    const inst = svc.instances.get('DP-1')!
    inst.pid = DEAD_PID
    inst.stopping = true
    await vi.advanceTimersByTimeAsync(3100)
    expect(exits).toEqual([])
  })
})

describe('exits and launches', () => {
  it('tells listeners about the phase of an exit', () => {
    const inst = { screen: 'A', wallpaperPath: '/w', split: false, span: null, startedAt: Date.now(), swappedAt: null, log: ['x'] } as never
    const seen: string[] = []
    const off = svc.onLweExit((i) => seen.push(i.phase))
    svc.emitExit(inst, true, 'boom')
    svc.emitExit({ ...(inst as object), swappedAt: Date.now() } as never, true, 'boom')
    svc.emitExit({ ...(inst as object), startedAt: Date.now() - 60_000 } as never, true, 'boom')
    off()
    svc.emitExit(inst, true, 'again')
    expect(seen).toEqual(['launch', 'hotswap', 'runtime'])
  })

  it('tells the launch listeners until they unsubscribe', () => {
    let calls = 0
    const off = svc.onLweLaunched(() => { calls++ })
    svc.notifyLaunched()
    off()
    svc.notifyLaunched()
    expect(calls).toBe(1)
  })

  it('remembers the renderer the engine reported', () => {
    expect(svc.getEngineRenderer()).toBeUndefined()
    svc.noteEngineRenderer('AMD')
    expect(svc.getEngineRenderer()).toBe('AMD')
  })
})

describe('stopping', () => {
  it('stops an adopted engine, clears its files and forgets it', async () => {
    const control = path.join(m.runtime, 'ctl')
    fs.writeFileSync(control, '')
    fs.writeFileSync(path.join(m.runtime, 'lwe-input-DP-1'), '')
    writeEntries([entry({ controlFile: control })])
    svc.getRunningInstances()
    const kill = vi.spyOn(process, 'kill').mockImplementation(((pid: number, sig?: string | number) => {
      if (sig === 0) { if (pid === process.pid && kill.mock.calls.length > 2) throw new Error('gone'); return true }
      return true
    }) as never)
    await svc.stopLwe('DP-1')
    kill.mockRestore()
    expect(svc.instances.size).toBe(0)
    expect(fs.existsSync(control)).toBe(false)
    expect(fs.existsSync(path.join(m.runtime, 'lwe-input-DP-1'))).toBe(false)
  })

  it('sends SIGKILL when the engine ignores the first signal', async () => {
    const signals: (string | number | undefined)[] = []
    let dead = false
    const kill = vi.spyOn(process, 'kill').mockImplementation(((pid: number, sig?: string | number) => {
      signals.push(sig)
      if (sig === 'SIGKILL') dead = true
      if (sig === 0 && dead) throw new Error('gone')
      return true
    }) as never)
    await svc.waitForExit({ pid: 4242, sandbox: null, hostPid: null }, 20)
    kill.mockRestore()
    expect(signals).toContain('SIGKILL')
  })

  it('does nothing for a screen without an engine', async () => {
    await expect(svc.stopLwe('nowhere')).resolves.toBeUndefined()
  })
})

describe('engines of an earlier Flatpak run', () => {
  beforeEach(() => { m.flatpak = true; m.flatpakId = 'run-2' })

  it('is alive when the host still shows the engine, and not when it does not', () => {
    writeEntries([entry({ sandbox: 'run-1', hostPid: 777 })])
    expect(svc.getRunningInstances()).toMatchObject([{ hostPid: 777 }])
  })

  it('is not adopted without a host pid or when the host process is another program', () => {
    writeEntries([entry({ sandbox: 'run-1', hostPid: null })])
    expect(svc.getRunningInstances()).toEqual([])
  })

  it('signals the host process, not its own pid', async () => {
    writeEntries([entry({ sandbox: 'run-1', hostPid: 777 })])
    svc.getRunningInstances()
    m.hostCmd = ''
    await svc.stopLwe('DP-1')
    expect(m.hostKilled[0]).toEqual([777, 'SIGTERM'])
  })

  it('refuses to signal an engine without a host pid', () => {
    expect(() => svc.signalEngine({ pid: 1, sandbox: 'run-1', hostPid: null }, 'SIGTERM')).toThrow(/host pid/)
  })

  it('asks the host about earlier engines before loading them', async () => {
    writeEntries([entry({ sandbox: 'run-1', hostPid: 777 })])
    await svc.checkEarlierRunEngines()
    expect(svc.inOtherSandbox({ sandbox: 'run-1' })).toBe(true)
    expect(svc.inOtherSandbox({ sandbox: 'run-2' })).toBe(false)
  })
})

describe('killAllLweProcesses', () => {
  it('counts what it killed', async () => {
    m.exec.mockResolvedValue({ stdout: '3\n' })
    await expect(svc.killAllLweProcesses()).resolves.toMatchObject({ ok: true, message: expect.stringContaining('3') })
  })

  it('says when nothing matched and when pkill failed', async () => {
    m.exec.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 1 }))
    await expect(svc.killAllLweProcesses()).resolves.toEqual({ ok: true, message: 'lwe.noProcesses' })
    m.exec.mockRejectedValueOnce(Object.assign(new Error('denied'), { code: 2 }))
    const failed = await svc.killAllLweProcesses()
    expect(failed.ok).toBe(false)
    expect(failed.message).toContain('denied')
  })

  it('forgets the engines it tracked and stops reporting them', async () => {
    writeEntries([entry()])
    svc.getRunningInstances()
    m.exec.mockResolvedValue({ stdout: '1' })
    await svc.killAllLweProcesses()
    expect(svc.instances.size).toBe(0)
    expect(fs.existsSync(path.join(m.runtime, 'lwe-instances.json'))).toBe(false)
  })
})

describe('how long a wallpaper has been playing', () => {
  const put = (screen: string, extra: Record<string, unknown> = {}) => {
    svc.instances.set(screen, {
      screen, pid: process.pid, child: { exitCode: null, signalCode: null }, wallpaperPath: '/v', launchKey: '', split: false, span: null,
      startedAt: 0, swappedAt: null, shownAt: null, pausedAt: null, stopping: false, log: [], history: [], controlFile: null, pauseFile: null,
      paused: false, sandbox: null, hostPid: null, ...extra
    } as never)
  }

  it('asks the engine of that screen, not another one with the same wallpaper', () => {
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now)
    put('DP-1', { shownAt: now - 50_000 })
    put('DP-2', { shownAt: now - 1000, span: ['DP-2', 'DP-3'] })
    expect(svc.playedMs('/v', 'DP-1')).toBe(50_000)
    expect(svc.playedMs('/v', 'DP-2')).toBe(1000)
    expect(svc.playedMs('/v', 'DP-3')).toBe(1000)
    expect(svc.playedMs('/other', 'DP-1')).toBeNull()
    vi.mocked(Date.now).mockRestore()
  })

  it('is at the start for one that was switched in during a pause', () => {
    const now = Date.now()
    put('DP-1', { shownAt: now - 1000, pausedAt: now - 60_000 })
    expect(svc.playedMs('/v', 'DP-1')).toBe(0)
  })
})
