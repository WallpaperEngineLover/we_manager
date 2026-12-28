import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  mode: 'span',
  screens: ['DP-1', 'HDMI-A-1'],
  disabled: [] as string[],
  help: '--screen-root --screen-span --screen-slot'
}))

vi.mock('electron', () => ({ app: { getPath: () => '/tmp' } }))
vi.mock('child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('child_process')>()),
  execFileSync: () => state.help
}))
vi.mock('../utils/platform', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/platform')>()),
  getConnectedScreens: () => state.screens,
  getMirroredScreens: () => []
}))
vi.mock('./config.service', () => ({
  getConfiguredWorkshopPath: () => null,
  getLweRepoUrl: () => null,
  getLweRepoBranch: () => null,
  getLweCmakeArgs: () => null,
  getAudioScreen: () => null,
  getAmbientVolume: () => null,
  getEngineLeds: () => ({ enabled: false, server: '127.0.0.1:6742', brightness: 100, boost: true, reduceFps: false }),
  getFullscreenPauseIgnore: () => [],
  getDefaultAudioSensitivity: () => 1,
  getDisablePuppetAnimation: () => false,
  getScriptLimits: () => false,
  getFreshProcessOnPathChange: () => false,
  getLoader: () => ({ textures: true, shaders: true, threads: 0 }),
  getDisabledScreens: () => state.disabled,
  getDisplayMode: () => state.mode
}))

const { buildLweArgs, spanScreens } = await import('./lwe-args')

describe('span display mode', () => {
  beforeEach(() => {
    state.mode = 'span'
    state.screens = ['DP-1', 'HDMI-A-1']
    state.disabled = []
    state.help = '--screen-root --screen-span --screen-slot'
  })

  it('stretches one wallpaper over every used screen', () => {
    const args = buildLweArgs('/w/a', { scalingMode: 'fill' })
    expect(args).not.toContain('--screen-root')
    expect(args.slice(args.indexOf('--screen-span'), args.indexOf('--screen-span') + 2)).toEqual([
      '--screen-span',
      'DP-1,HDMI-A-1'
    ])
    expect(args.indexOf('--scaling')).toBeGreaterThan(args.indexOf('--screen-span'))
    expect(args.at(-1)).toBe('/w/a')
  })

  it('leaves out unchecked screens', () => {
    state.screens = ['DP-1', 'HDMI-A-1', 'DP-2']
    state.disabled = ['DP-2']
    expect(spanScreens()).toEqual(['DP-1', 'HDMI-A-1'])
  })

  it('falls back to a plain screen when there is nothing to span', () => {
    state.screens = ['DP-1']
    expect(buildLweArgs('/w/a', {})).toEqual(expect.arrayContaining(['--screen-root', 'DP-1']))
    expect(buildLweArgs('/w/a', {})).not.toContain('--screen-span')
  })

  it('keeps one screen root per screen in the shared mode', () => {
    state.mode = 'shared'
    const args = buildLweArgs('/w/a', {})
    expect(args).not.toContain('--screen-span')
    expect(args.filter((a) => a === '--screen-root')).toHaveLength(2)
  })

  it('restarts an engine for all screens when one is unchecked, in the shared mode too', async () => {
    const { launchKey } = await import('./lwe-hotswap')
    for (const mode of ['shared', 'span']) {
      state.mode = mode
      state.disabled = []
      const before = [launchKey({ screen: '*' }), launchKey({ screen: 'DP-1' })]
      state.disabled = ['HDMI-A-1']
      expect(launchKey({ screen: '*' })).not.toBe(before[0])
      expect(launchKey({ screen: 'DP-1' })).toBe(before[1])
    }
  })

  it('needs an engine that lists --screen-span', async () => {
    state.help = '--screen-root --screen-slot'
    vi.resetModules()
    const older = await import('./lwe-args')
    expect(older.spanScreens()).toBeNull()
    expect(older.buildLweArgs('/w/a', {})).not.toContain('--screen-span')
  })

  it('does not touch a launch for a single screen', () => {
    const args = buildLweArgs('/w/a', { screen: 'DP-1' })
    expect(args).toEqual(expect.arrayContaining(['--screen-root', 'DP-1']))
    expect(args).not.toContain('--screen-span')
  })

  it('spans just the screens of a group next to the others', () => {
    state.mode = 'per-screen'
    const args = buildLweArgs('/w/a', { screen: 'DP-1', span: ['DP-1', 'HDMI-A-1'], zoom: 1.2 })
    expect(args).not.toContain('--screen-root')
    const at = args.indexOf('--screen-span')
    expect(args.slice(at, at + 2)).toEqual(['--screen-span', 'DP-1,HDMI-A-1'])
    expect(args.indexOf('--zoom')).toBeGreaterThan(at)
  })

  it('does not span a group of one', () => {
    const args = buildLweArgs('/w/a', { screen: 'DP-1', span: ['DP-1'] })
    expect(args).toEqual(expect.arrayContaining(['--screen-root', 'DP-1']))
    expect(args).not.toContain('--screen-span')
  })
})
