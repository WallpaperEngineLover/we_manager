import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ScreenTarget } from '@shared/types'
import type { LweInstance } from './lwe-instances'
import type { Player } from './playlist-player-state'

const h = vi.hoisted(() => ({
  enabled: true,
  owns: true,
  players: new Map<string, unknown>(),
  instances: [] as unknown[],
  listening: true,
  canPause: true,
  signals: [] as string[]
}))

vi.mock('./config.service', () => ({ getPauseWallpaperWithPlaylist: () => h.enabled }))
vi.mock('./lwe-args', () => ({ ALL_SCREENS: '*' }))
vi.mock('./lwe-features', () => ({ supports: () => h.canPause }))
vi.mock('./lwe-instances', () => ({
  controlFileReachable: () => true,
  coveredScreens: (inst: LweInstance) => inst.span ?? [inst.screen],
  isListening: () => h.listening,
  liveInstances: () => h.instances,
  onLweLaunched: () => () => {},
  persistInstances: () => {},
  signalEngine: (inst: LweInstance, signal: string) => { h.signals.push(`${inst.screen} ${signal}`) }
}))
vi.mock('./playlist-player-state', () => ({
  playerCovering: (screen: ScreenTarget) => h.players.get(screen) ?? h.players.get('*'),
  owns: () => h.owns,
  onPlaybackStateChanged: () => () => {}
}))

import { areWallpapersPaused, keepPlaying, setWallpapersPaused, syncEnginePause } from './playlist-pause.service'

let dir = ''

function player(screen: ScreenTarget, extra: { isPlaying?: boolean; hold?: Player['hold'] } = {}): void {
  const { isPlaying = false, hold = null } = extra
  h.players.set(screen, { state: { playlistId: 'pl', isPlaying }, hold } as Player)
}

function engine(screen: ScreenTarget, extra: Partial<LweInstance> = {}): LweInstance {
  const inst = { screen, span: null, stopping: false, paused: false, pauseFile: path.join(dir, `${screen}.pause`), ...extra } as LweInstance
  h.instances.push(inst)
  return inst
}

const written = (inst: LweInstance): string | null => (fs.existsSync(inst.pauseFile!) ? fs.readFileSync(inst.pauseFile!, 'utf8') : null)

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wem-pause-'))
  h.enabled = true
  h.owns = true
  h.players.clear()
  h.instances = []
  h.listening = true
  h.signals = []
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('pausing with the playlist', () => {
  it('pauses an engine for a paused playlist, once, and resumes it', () => {
    player('*')
    const inst = engine('DP-1')

    syncEnginePause()
    syncEnginePause()
    expect(written(inst)).toBe('on\n')
    expect(h.signals).toEqual(['DP-1 SIGUSR2'])

    player('*', { isPlaying: true })
    syncEnginePause()
    expect(written(inst)).toBe('off\n')
    expect(inst.paused).toBe(false)
  })

  it('leaves alone what was never paused, and engines without a pause file', () => {
    player('DP-1')
    engine('DP-1', { pauseFile: null })
    player('DP-2', { isPlaying: true })
    engine('DP-2')
    syncEnginePause()
    expect(h.signals).toEqual([])
  })

  it('wants none while the setting is off, something else took the screen, or the player is only held', () => {
    const inst = engine('DP-1')
    player('DP-1')
    h.owns = false
    syncEnginePause()
    h.owns = true
    h.enabled = false
    syncEnginePause()
    h.enabled = true
    for (const extra of [{ isPlaying: true }, { hold: 'suspended' as const }, { hold: 'released' as const }]) {
      player('DP-1', extra)
      syncEnginePause()
    }
    expect(written(inst)).toBeNull()
  })

  it('needs every screen of a spanning engine paused', () => {
    const inst = engine('DP-1', { span: ['DP-1', 'DP-2'] })
    player('DP-1')
    syncEnginePause()
    expect(written(inst)).toBeNull()
    player('DP-2')
    syncEnginePause()
    expect(written(inst)).toBe('on\n')
  })

  it('only writes the file for an engine that is still loading', () => {
    h.listening = false
    player('DP-1')
    const inst = engine('DP-1')

    syncEnginePause()

    expect(written(inst)).toBe('on\n')
    expect(h.signals).toEqual([])
  })

  it('keeps a screen playing while asked to', () => {
    player('*')
    const first = engine('DP-1')
    const second = engine('DP-2')
    syncEnginePause()

    const release = keepPlaying('DP-1')
    syncEnginePause()
    expect([written(first), written(second)]).toEqual(['off\n', 'on\n'])

    release()
    syncEnginePause()
    expect(written(first)).toBe('on\n')

    keepPlaying('*')()
    syncEnginePause()
    expect([written(first), written(second)]).toEqual(['on\n', 'on\n'])
  })
})

describe('pausing every wallpaper', () => {
  it('works without the playlist setting and keeps the paused time out of the shown time', () => {
    h.enabled = false
    const now = vi.spyOn(Date, 'now').mockReturnValue(10_000)
    const inst = engine('DP-1', { shownAt: 4000 })
    setWallpapersPaused(true)
    expect(written(inst)).toBe('on\n')
    now.mockReturnValue(15_000)
    setWallpapersPaused(false)
    expect(written(inst)).toBe('off\n')
    expect(inst.shownAt).toBe(9000)
  })

  it('does not count wallpapers as paused that an older engine keeps playing', () => {
    h.canPause = false
    setWallpapersPaused(true)
    expect(areWallpapersPaused()).toBe(false)
    h.canPause = true
    engine('DP-1', { pauseFile: null })
    setWallpapersPaused(true)
    expect(areWallpapersPaused()).toBe(false)
    engine('DP-2')
    setWallpapersPaused(true)
    expect(areWallpapersPaused()).toBe(true)
    setWallpapersPaused(false)
  })
})
