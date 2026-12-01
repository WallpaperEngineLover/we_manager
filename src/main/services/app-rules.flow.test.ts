import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  rules: [] as unknown[],
  processes: new Set<string>(),
  audio: false,
  runAction: null as unknown as ReturnType<typeof vi.fn>,
  runScreenAction: null as unknown as ReturnType<typeof vi.fn>,
  screens: ['DP-1'],
  captured: { 'DP-1': { type: 'wallpaper', wallpaperId: 'old' } } as Record<string, unknown>,
  running: new Set<string>(),
  instances: [] as unknown[],
  stored: {} as Record<string, unknown>,
  notified: [] as { name: string; state: string }[],
  playlists: [] as unknown[],
  profiles: [] as unknown[],
  wallpapers: {} as Record<string, unknown>
}))
h.runAction = vi.fn<(a: unknown, s: string) => Promise<void>>(() => Promise.resolve())
h.runScreenAction = vi.fn<(a: unknown, s: string) => Promise<void>>(() => Promise.resolve())

vi.mock('../utils/safeStore', () => ({
  openStore: () => {
    const data: Record<string, unknown> = { rules: h.rules, layers: h.stored.layers ?? {}, active: h.stored.active ?? [] }
    return { get: (k: string) => data[k], set: (k: string, v: unknown) => { data[k] = v; h.stored[k] = v } }
  }
}))
vi.mock('../utils/processes', () => ({ listProcessNames: async () => h.processes }))
vi.mock('../utils/audio-activity', () => ({ isAudioPlaying: async () => h.audio }))
vi.mock('../utils/flatpak', () => ({ isFlatpak: () => false, hostPidOf: async () => undefined }))
vi.mock('../utils/instanceCover', () => ({ instanceDrawingOn: (list: { screen: string }[], screen: string) => list.find((i) => i.screen === screen) }))
vi.mock('../utils/notifyWindow', () => ({ sendToRenderer: (_c: string, p: { name: string; state: string }) => h.notified.push(p) }))
vi.mock('./lwe-instances', () => ({ getRunningInstances: () => h.instances, isLweRunning: (s: string) => h.running.has(s) }))
vi.mock('./profile.service', () => ({ captureScreens: () => h.captured, getProfiles: () => h.profiles }))
vi.mock('./playlist.service', () => ({ getAllPlaylists: () => h.playlists }))
vi.mock('./library.service', () => ({ getWallpaper: (id: string) => h.wallpapers[id] }))
vi.mock('./rule-actions.service', () => ({ actionScreens: () => h.screens, runAction: h.runAction, runScreenAction: h.runScreenAction }))

const rule = (extra: Record<string, unknown> = {}) => ({
  id: 'r1', name: 'Game', enabled: true, condition: { type: 'process', names: ['game'] },
  action: { type: 'stop' }, screen: '*', revert: false, ...extra
})

async function start(rules: unknown[]) {
  vi.resetModules()
  h.rules = rules
  const service = await import('./app-rules.service')
  service.initAppRules()
  await vi.advanceTimersByTimeAsync(0)
  return service
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  h.processes = new Set()
  h.audio = false
  h.stored = {}
  h.notified = []
  h.running.clear()
  h.instances = []
  h.playlists = []
  h.profiles = []
  h.wallpapers = {}
  h.screens = ['DP-1']
  h.runAction.mockResolvedValue(undefined)
  h.runScreenAction.mockResolvedValue(undefined)
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => { vi.useRealTimers() })

describe('rule list', () => {
  it('saves, replaces and deletes rules', async () => {
    const service = await start([])
    const saved = service.saveAppRule({ ...rule(), id: undefined } as never)
    expect(saved.id).toBeTruthy()
    service.saveAppRule({ ...saved, name: 'Renamed' })
    expect(service.getAppRules()).toHaveLength(1)
    expect(service.getAppRules()[0].name).toBe('Renamed')
    service.deleteAppRule(saved.id)
    expect(service.getAppRules()).toEqual([])
  })
})

describe('running rules', () => {
  it('fires the action once when the process shows up and tells the window', async () => {
    const service = await start([rule()])
    expect(h.runAction).not.toHaveBeenCalled()
    h.processes = new Set(['game'])
    await vi.advanceTimersByTimeAsync(2000)
    expect(h.runAction).toHaveBeenCalledTimes(1)
    expect(service.getActiveRuleIds()).toEqual(['r1'])
    expect(h.notified).toContainEqual({ name: 'Game', state: 'started' })
    await vi.advanceTimersByTimeAsync(4000)
    expect(h.runAction).toHaveBeenCalledTimes(1)
    expect(h.stored.active).toEqual(['r1'])
  })

  it('goes back to what was there when the process ends', async () => {
    await start([rule({ revert: true })])
    h.processes = new Set(['game'])
    await vi.advanceTimersByTimeAsync(2000)
    expect(h.stored.layers).toBeTruthy()
    h.processes = new Set()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(h.runScreenAction).toHaveBeenCalledWith({ type: 'wallpaper', wallpaperId: 'old' }, 'DP-1')
    expect(h.notified).toContainEqual({ name: 'Game', state: 'ended' })
  })

  it('reports a failing action and forgets the layers it saved', async () => {
    await start([rule({ revert: true })])
    h.runAction.mockRejectedValue(new Error('bad'))
    h.processes = new Set(['game'])
    await vi.advanceTimersByTimeAsync(2000)
    expect(h.notified).toContainEqual({ name: 'Game', state: 'failed' })
    expect(h.stored.layers).toEqual({})
  })

  it('gives up going back after a few failed attempts', async () => {
    await start([rule({ revert: true })])
    h.processes = new Set(['game'])
    await vi.advanceTimersByTimeAsync(2000)
    h.runScreenAction.mockRejectedValue(new Error('no'))
    h.processes = new Set()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(h.notified).toContainEqual({ name: 'Game', state: 'restoreFailed' })
  })

  it('reacts to audio rules', async () => {
    await start([rule({ id: 'a', name: 'Music', condition: { type: 'audio' } })])
    h.audio = true
    await vi.advanceTimersByTimeAsync(2000)
    expect(h.runAction).toHaveBeenCalledTimes(1)
  })

  it('applies a changed action to a rule that is already active', async () => {
    const service = await start([rule({ revert: true })])
    h.processes = new Set(['game'])
    await vi.advanceTimersByTimeAsync(2000)
    service.saveAppRule(rule({ revert: true, action: { type: 'pause' } }) as never)
    await vi.advanceTimersByTimeAsync(2000)
    expect(h.runAction).toHaveBeenCalledTimes(2)
  })

  it('does not run disabled rules or poll without rules', async () => {
    await start([rule({ enabled: false })])
    h.processes = new Set(['game'])
    await vi.advanceTimersByTimeAsync(10_000)
    expect(h.runAction).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('after a restart', () => {
  it('runs the action again for a rule that was active when the app closed, if the screen is not showing it', async () => {
    h.stored = { active: ['r1'] }
    h.processes = new Set(['game'])
    await start([rule()])
    expect(h.runAction).toHaveBeenCalledTimes(1)
  })

  it('leaves it alone when the wallpaper is already showing', async () => {
    h.stored = { active: ['r1'] }
    h.processes = new Set(['game'])
    h.running.add('DP-1')
    h.wallpapers.w = { localPath: '/lib/w' }
    h.instances = [{ screen: 'DP-1', wallpaperPath: '/lib/w/scene.pkg' }]
    await start([rule({ action: { type: 'wallpaper', wallpaperId: 'w' } })])
    expect(h.runAction).not.toHaveBeenCalled()
  })

  it('runs it when another wallpaper is showing', async () => {
    h.stored = { active: ['r1'] }
    h.processes = new Set(['game'])
    h.running.add('DP-1')
    h.wallpapers.w = { localPath: '/lib/w' }
    h.instances = [{ screen: 'DP-1', wallpaperPath: '/lib/other' }]
    await start([rule({ action: { type: 'wallpaper', wallpaperId: 'w' } })])
    expect(h.runAction).toHaveBeenCalledTimes(1)
  })
})

describe('importing Wallpaper Engine rules', () => {
  function configFile(json: unknown): string {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ar-')), 'c.json')
    fs.writeFileSync(file, JSON.stringify(json))
    return file
  }

  it('is empty for an unreadable file', async () => {
    const service = await start([])
    expect(service.importWEAppRules('/nope.json')).toEqual({ imported: 0, skipped: 0 })
  })

  it('takes the profile with the most rules and does not import twice', async () => {
    h.wallpapers['123'] = { localPath: '/lib/123' }
    h.playlists = [{ id: 'pl-1', title: 'Night' }]
    const service = await start([])
    const file = configFile({
      a: { general: { user: { apprules: [{ executable: 'x.exe', condition: 'run', action: 'stop' }] } } },
      b: {
        general: {
          user: {
            apprules: [
              { executable: 'game.exe', condition: 'run', action: 'stop' },
              { executable: 'mpv', condition: 'run', action: 'loadwallpaper', file: '/x/431960/123/project.json' },
              { executable: 'code', condition: 'run', action: 'loadplaylist', file: 'Night' },
              { executable: 'bad.exe', condition: 'fullscreen', action: 'pause' }
            ]
          }
        }
      }
    })
    expect(service.importWEAppRules(file)).toEqual({ imported: 3, skipped: 1 })
    expect(service.importWEAppRules(file)).toEqual({ imported: 0, skipped: 1 })
    expect(service.getAppRules().map((r) => r.action.type)).toEqual(['stop', 'wallpaper', 'playlist'])
  })
})
