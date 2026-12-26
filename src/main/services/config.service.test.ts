import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const userData = vi.hoisted(() => ({ dir: '' }))
const stores = vi.hoisted(() => [] as Record<string, unknown>[])

vi.mock('electron', () => ({ app: { getPath: () => userData.dir } }))
vi.mock('../utils/safeStore', () => {
  class MemoryStore {
    data: Record<string, unknown>
    constructor(private defaults: Record<string, unknown>) {
      this.data = structuredClone(defaults)
      stores.push(this.data)
    }
    get(key: string, fallback?: unknown) { return key in this.data ? this.data[key] : fallback }
    set(key: string, value: unknown) { this.data[key] = value }
    reset(...keys: string[]) { for (const k of keys) this.data[k] = structuredClone(this.defaults[k]) }
  }
  return { openStore: (o: { defaults: Record<string, unknown> }) => new MemoryStore(o.defaults) }
})

const config = await import('./config.service')

beforeEach(() => {
  userData.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfg-'))
})

describe('plain settings', () => {
  it('stores and returns simple values', () => {
    config.setConfiguredWorkshopPath('/w')
    expect(config.getConfiguredWorkshopPath()).toBe('/w')
    expect(config.isWorkshopPathConfigured()).toBe(true)
    config.setConfiguredBackupPath('/b')
    expect(config.getConfiguredBackupPath()).toBe('/b')
    expect(config.isBackupPathConfigured()).toBe(true)
    config.setTrayEnabled(true)
    expect(config.getTrayEnabled()).toBe(true)
    config.setAutostart(true, true)
    expect([config.getAutostartEnabled(), config.getAutostartMinimized()]).toEqual([true, true])
    config.setAutostartPlaylistId('p')
    expect(config.getAutostartPlaylistId()).toBe('p')
    config.setKillLweOnQuit(true)
    expect(config.getKillLweOnQuit()).toBe(true)
    config.setWorkshopLockedPath('/locked')
    expect(config.getWorkshopLockedPath()).toBe('/locked')
  })

  it('keeps the on/off switches', () => {
    const pairs: [() => boolean, (v: boolean) => void][] = [
      [config.getAutoUnsubscribeAfterBackup, config.setAutoUnsubscribeAfterBackup],
      [config.getWorkshopLockEnabled, config.setWorkshopLockEnabled],
      [config.getSkipPlaylistResume, config.setSkipPlaylistResume],
      [config.getPauseWallpaperWithPlaylist, config.setPauseWallpaperWithPlaylist],
      [config.getFreshProcessOnPathChange, config.setFreshProcessOnPathChange],
      [config.getStopPlaylistsOnKillAll, config.setStopPlaylistsOnKillAll],
      [config.getForgetOnKillAll, config.setForgetOnKillAll],
      [config.getRecommendedFpsEnabled, config.setRecommendedFpsEnabled],
      [config.getRecommendedWebFpsEnabled, config.setRecommendedWebFpsEnabled],
      [config.getDisablePuppetAnimation, config.setDisablePuppetAnimation],
      [config.getScriptLimits, config.setScriptLimits]
    ]
    for (const [get, set] of pairs) {
      const before = get()
      set(!before)
      expect(get()).toBe(!before)
    }
  })

  it('keeps nullable numbers and screens', () => {
    config.setDefaultFps(30)
    expect(config.getDefaultFps()).toBe(30)
    config.setAmbientVolume(64)
    expect(config.getAmbientVolume()).toBe(64)
    config.setAudioScreen('DP-1')
    expect(config.getAudioScreen()).toBe('DP-1')
    config.setDefaultAudioSensitivity(2)
    expect(config.getDefaultAudioSensitivity()).toBe(2)
    config.setDisabledScreens(['HDMI-1'])
    expect(config.getDisabledScreens()).toEqual(['HDMI-1'])
    config.setPlayScreenDefault('DP-2')
    expect(config.getPlayScreenDefault()).toBe('DP-2')
    config.setPlayScreenDefault(null)
    expect(config.getPlayScreenDefault()).toBeNull()
    config.setDisplayMode('shared')
    expect(config.getDisplayMode()).toBe('shared')
    config.setSteamIdentity('standalone')
    expect(config.getSteamIdentity()).toBe('standalone')
  })
})

describe('libraries', () => {
  it('names the old plain path entries after their folder', () => {
    config.setExtraLibraries([{ path: '/a/b', name: 'B' }])
    expect(config.getExtraLibraries()).toEqual([{ path: '/a/b', name: 'B' }])
  })
})

describe('normalized settings', () => {
  it('cleans video, appearance, loader and card settings on the way in', () => {
    expect(config.setVideoToolSettings({ crf: 999 }).crf).toBeLessThan(999)
    expect(config.getVideoToolSettings().crf).toBeLessThan(999)
    const looks = config.setAppearance({ accentHue: 10 })
    expect(looks.accentHue).toBe(10)
    expect(config.getAppearance().accentHue).toBe(10)
    config.setAppearance({ windowOpacity: 90 })
    expect(config.getAppearance()).toMatchObject({ accentHue: 10, windowOpacity: 90 })
    expect(config.getCardBorders()).toBeTruthy()
    config.setCardBorders(config.getCardBorders())
    config.setCardBadges(config.getCardBadges())
    config.setLoader(config.getLoader())
    expect(config.getLoader()).toBeTruthy()
    config.setLanguagePreference('de')
    expect(config.getLanguagePreference()).toBe('de')
    config.setUpdateChecks({ app: true, engine: false } as never)
    expect(config.getUpdateChecks()).toBeTruthy()
    config.setDismissedUpdates({ app: '1.0' })
    expect(config.getDismissedUpdates()).toEqual({ app: '1.0' })
  })

  it('fills in LED fields an older settings file did not have', () => {
    config.setLeds({ enabled: true, server: 's', brightness: 5, boost: false, reduceFps: false } as never)
    expect(config.getLeds()).toMatchObject({ enabled: true, scene: true, video: true, sourceMonitor: '' })
  })
})

describe('lists', () => {
  it('ignores a creator once and can bring them back', () => {
    config.ignoreCreator('1')
    config.ignoreCreator('1')
    config.ignoreCreator('2')
    expect(config.getIgnoredCreators()).toEqual(['1', '2'])
    config.unignoreCreator('1')
    expect(config.getIgnoredCreators()).toEqual(['2'])
  })

  it('trims and de-duplicates the fullscreen ignore list', () => {
    config.setFullscreenPauseIgnore([' a ', 'a', '', 'b'])
    expect(config.getFullscreenPauseIgnore()).toEqual(['a', 'b'])
  })

  it('keeps the repo and cmake settings trimmed or empty', () => {
    config.setLweRepo('  https://x  ', ' ')
    expect([config.getLweRepoUrl(), config.getLweRepoBranch()]).toEqual(['https://x', null])
    config.setLweCmakeArgs('  -DX=1 ')
    expect(config.getLweCmakeArgs()).toBe('-DX=1')
    config.setLweCmakeArgs('')
    expect(config.getLweCmakeArgs()).toBeNull()
  })
})

describe('split screens', () => {
  it('forgets a split without wallpapers on the default layout', () => {
    config.setSplitScreen('DP-1', { layout: 'aspect', slots: [{ wallpaperId: '1' }] } as never)
    expect(Object.keys(config.getSplitScreens())).toEqual(['DP-1'])
    config.setSplitScreen('DP-1', { layout: 'aspect', slots: [] } as never)
    expect(config.getSplitScreens()).toEqual({})
  })

  it('keeps a chosen layout that has no wallpaper yet, and drops on null', () => {
    config.setSplitScreen('DP-2', { layout: 'grid', slots: [] } as never)
    expect(config.getSplitScreens()['DP-2']).toBeDefined()
    config.setSplitScreen('DP-2', null)
    expect(config.getSplitScreens()['DP-2']).toBeUndefined()
  })
})

describe('engine flags and presets', () => {
  it('keeps disableAnimations under its own key', () => {
    config.setGlobalEngineFlags({ automute: true, disableAnimations: true } as never)
    const stored = stores.find((data) => 'engineFlags' in data)!
    expect(stored).toMatchObject({ disableAnimations: true, engineFlags: { automute: true } })
    expect(stored.engineFlags).not.toHaveProperty('disableAnimations')
    expect(config.getGlobalEngineFlags()).toMatchObject({ automute: true, disableAnimations: true })
    config.setGlobalEngineFlags({ automute: false } as never)
    expect(config.getGlobalEngineFlags().disableAnimations).toBe(false)
  })

  it('does not store built-in presets', () => {
    config.setEngineFlagPresets([{ id: 'a', name: 'a', flags: {} }, { id: 'b', name: 'b', flags: {}, builtIn: true }] as never)
    expect(config.getEngineFlagPresets().map((p) => p.id)).toEqual(['a'])
  })

  it('resets only the engine-related settings', () => {
    config.setDefaultFps(60)
    config.setConfiguredBackupPath('/b')
    config.setSplitScreen('DP-1', { layout: 'aspect', slots: [{ wallpaperId: '1' }] } as never)
    config.resetEngineSettings()
    expect(config.getDefaultFps()).toBeNull()
    expect(config.getSplitScreens()).toEqual({})
    expect(config.getConfiguredBackupPath()).toBe('/b')
  })
})

describe('WE config files', () => {
  it('points the old workshop paths at the configured one', () => {
    config.setConfiguredWorkshopPath('/home/me/ws')
    const source = path.join(userData.dir, 'src.json')
    fs.writeFileSync(source, '{"a":"D:/Games/steamapps/workshop/content/431960/123/x.pkg","b":"/mnt/s/steamapps/workshop/content/431960/9"}')
    const dest = config.importWEConfigFile(source)
    expect(dest).toBe(path.join(userData.dir, 'we-config.json'))
    expect(fs.readFileSync(dest, 'utf8')).toBe('{"a":"/home/me/ws/123/x.pkg","b":"/home/me/ws/9"}')
  })

  it('refuses to import before the workshop path is set', async () => {
    vi.resetModules()
    const fresh = await import('./config.service')
    expect(() => fresh.importWEConfigFile('/nope')).toThrow(/Workshop path/)
  })

  it('writes an empty skeleton', () => {
    const dest = config.createFreshConfig()
    expect(JSON.parse(fs.readFileSync(dest, 'utf8'))['~'].general.playlists).toEqual([])
  })
})
