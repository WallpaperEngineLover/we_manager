import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { IpcChannels } from '@shared/ipc-channels'

type Handler = (...args: unknown[]) => unknown
const handlers = new Map<string, Handler>()

const dialogs = vi.hoisted(() => ({
  showOpenDialog: vi.fn<(win: unknown, opts: unknown) => Promise<{ canceled: boolean; filePaths: string[] }>>()
}))

// every export of these modules becomes one shared spy, created when first read
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, fn: Handler) => handlers.set(channel, fn) },
  dialog: { showOpenDialog: dialogs.showOpenDialog },
  BrowserWindow: { getFocusedWindow: () => ({ focused: true }) }
}))
function auto(overrides: Record<string, unknown> = {}) {
  const cache: Record<string | symbol, unknown> = { ...overrides }
  return new Proxy(cache, {
    get: (target, key) => {
      if (key === 'then') return undefined
      if (!(key in target)) target[key] = vi.fn<(...args: unknown[]) => unknown>()
      return target[key]
    },
    has: () => true
  })
}
vi.mock('../services/appearance.service', () => auto())
vi.mock('../services/config.service', () => auto())
vi.mock('../services/display.service', () => auto())
vi.mock('../services/lwe-hotswap', () => auto())
vi.mock('../services/playlist-pause.service', () => auto())
vi.mock('../services/playlist-player.service', () => auto())
vi.mock('../services/watcher.service', () => auto())
vi.mock('../services/led-effect.service', () => auto())
vi.mock('../services/lwe-args', () => auto())
vi.mock('../services/lwe-features', () => auto({ supports: () => true }))
vi.mock('../services/openrgb', () => auto({ listOpenRgbDevices: async () => ['Mouse'] }))
vi.mock('../services/steam.service', () => auto())
vi.mock('../services/playlist-transfer.service', () => auto())
vi.mock('../services/tray.service', () => auto())
vi.mock('../services/workshop-lock.service', () => auto())
vi.mock('../services/autostart.service', () => auto())
vi.mock('../utils/paths', () => auto())
vi.mock('../utils/platform', () => auto())
vi.mock('../i18n', () => auto({ t: (k: string) => k }))

const paths = await import('../utils/paths')
const cfg = await import('../services/config.service')
const display = await import('../services/display.service')
const lwe = await import('../services/lwe-hotswap')
const playlist = await import('../services/playlist-player.service')
const watcher = await import('../services/watcher.service')
const tray = await import('../services/tray.service')
const autostart = await import('../services/autostart.service')
const appearance = await import('../services/appearance.service')
const playlistTransfer = await import('../services/playlist-transfer.service')
const steam = await import('../services/steam.service')
const { registerConfigHandlers } = await import('./config.handlers')

const call = async (channel: string, ...args: unknown[]) => handlers.get(channel)!({}, ...args)
const spy = (fn: unknown) => fn as ReturnType<typeof vi.fn>

registerConfigHandlers()

beforeEach(() => {
  vi.clearAllMocks()
  spy(cfg.getDisplayMode).mockReturnValue('shared')
  spy(cfg.getExtraLibraries).mockReturnValue([])
  spy(cfg.getConfiguredBackupPath).mockReturnValue(null)
  spy(cfg.getConfiguredWorkshopPath).mockReturnValue(null)
  spy(paths.getWorkshopPath).mockReturnValue('/ws')
  spy(cfg.getGlobalEngineFlags).mockReturnValue({})
  spy(display.resetDisplays).mockResolvedValue(undefined)
  spy(display.pushToEngines).mockResolvedValue(undefined)
  spy(lwe.hotswapLweSettings).mockResolvedValue(undefined)
})

describe('config get', () => {
  it('collects every setting for the window', async () => {
    spy(appearance.getLaunchAppearance).mockReturnValue({ windowOpacity: 100 })
    spy(cfg.getConfiguredWorkshopPath).mockReturnValue('/ws')
    spy(cfg.getEngineFlagPresets).mockReturnValue([{ id: 'mine', name: 'Mine', flags: {} }])
    const config = (await call(IpcChannels.CONFIG_GET)) as Record<string, unknown>
    expect(config.workshopPath).toBe('/ws')
    expect((config.engineFlagPresets as { id: string }[]).some((p) => p.id === 'mine')).toBe(true)
    expect((config.engineFlagPresets as unknown[]).length).toBeGreaterThan(1)
  })
})

describe('simple setters', () => {
  it.each([
    [IpcChannels.CONFIG_SET_KILL_LWE_ON_QUIT, 'setKillLweOnQuit', true],
    [IpcChannels.CONFIG_SET_SKIP_PLAYLIST_RESUME, 'setSkipPlaylistResume', true],
    [IpcChannels.CONFIG_SET_PAUSE_WALLPAPER_WITH_PLAYLIST, 'setPauseWallpaperWithPlaylist', true],
    [IpcChannels.CONFIG_SET_FRESH_PROCESS_ON_PATH_CHANGE, 'setFreshProcessOnPathChange', false],
    [IpcChannels.CONFIG_SET_STOP_PLAYLISTS_ON_KILL_ALL, 'setStopPlaylistsOnKillAll', true],
    [IpcChannels.CONFIG_SET_FORGET_ON_KILL_ALL, 'setForgetOnKillAll', true],
    [IpcChannels.CONFIG_SET_AUTO_UNSUBSCRIBE, 'setAutoUnsubscribeAfterBackup', true],
    [IpcChannels.CONFIG_SET_DEFAULT_FPS, 'setDefaultFps', 30],
    [IpcChannels.CONFIG_SET_RECOMMENDED_FPS, 'setRecommendedFpsEnabled', true],
    [IpcChannels.CONFIG_SET_RECOMMENDED_WEB_FPS, 'setRecommendedWebFpsEnabled', false],
    [IpcChannels.CONFIG_SET_AUDIO_SCREEN, 'setAudioScreen', 'DP-1'],
    [IpcChannels.CONFIG_SET_AMBIENT_VOLUME, 'setAmbientVolume', 50],
    [IpcChannels.CONFIG_SET_DEFAULT_AUDIO_SENSITIVITY, 'setDefaultAudioSensitivity', 2],
    [IpcChannels.CONFIG_SET_DISABLE_PUPPET_ANIMATION, 'setDisablePuppetAnimation', true],
    [IpcChannels.CONFIG_SET_SCRIPT_LIMITS, 'setScriptLimits', true],
    [IpcChannels.CONFIG_SET_STEAM_IDENTITY, 'setSteamIdentity', 'standalone'],
    [IpcChannels.CONFIG_IGNORE_CREATOR, 'ignoreCreator', '7'],
    [IpcChannels.CONFIG_UNIGNORE_CREATOR, 'unignoreCreator', '7'],
    [IpcChannels.CONFIG_SET_LWE_CMAKE_ARGS, 'setLweCmakeArgs', '-DX=1'],
    [IpcChannels.CONFIG_SET_ENGINE_PRESETS, 'setEngineFlagPresets', []]
  ] as const)('%s calls %s', async (channel, name, value) => {
    const result = await call(channel, value)
    expect(spy((cfg as never)[name])).toHaveBeenCalledWith(value)
    expect(result).toEqual({ ok: true })
  })

  it('stores the lists and objects it is given', async () => {
    const leds = { enabled: true }
    await call(IpcChannels.CONFIG_SET_LEDS, leds)
    expect(cfg.setLeds).toHaveBeenCalledWith(leds)
    await call(IpcChannels.CONFIG_SET_LOADER, { a: 1 })
    expect(cfg.setLoader).toHaveBeenCalledWith({ a: 1 })
    await call(IpcChannels.CONFIG_SET_LWE_REPO, 'url', 'main')
    expect(cfg.setLweRepo).toHaveBeenCalledWith('url', 'main')
    await call(IpcChannels.CONFIG_SET_CARD_BORDERS, { x: 1 })
    expect(cfg.setCardBorders).toHaveBeenCalledWith({ x: 1 })
    await call(IpcChannels.CONFIG_SET_CARD_BADGES, { y: 1 })
    expect(cfg.setCardBadges).toHaveBeenCalledWith({ y: 1 })
  })

  it('keeps only strings in the fullscreen ignore list and the disabled screens', async () => {
    await call(IpcChannels.CONFIG_SET_FULLSCREEN_PAUSE_IGNORE, ['a', 3, null, 'b'])
    expect(cfg.setFullscreenPauseIgnore).toHaveBeenCalledWith(['a', 'b'])
    await call(IpcChannels.CONFIG_SET_FULLSCREEN_PAUSE_IGNORE, 'nope')
    expect(cfg.setFullscreenPauseIgnore).toHaveBeenLastCalledWith([])
    await call(IpcChannels.CONFIG_SET_DISABLED_SCREENS, ['DP-1', 5])
    expect(cfg.setDisabledScreens).toHaveBeenCalledWith(['DP-1'])
  })

  it('keeps a screen name as the play screen and anything else as none', async () => {
    await call(IpcChannels.CONFIG_SET_PLAY_SCREEN_DEFAULT, 'DP-2')
    expect(cfg.setPlayScreenDefault).toHaveBeenLastCalledWith('DP-2')
    await call(IpcChannels.CONFIG_SET_PLAY_SCREEN_DEFAULT, null)
    expect(cfg.setPlayScreenDefault).toHaveBeenLastCalledWith(null)
    await call(IpcChannels.CONFIG_SET_PLAY_SCREEN_DEFAULT, 7)
    expect(cfg.setPlayScreenDefault).toHaveBeenLastCalledWith(null)
    await call(IpcChannels.CONFIG_SET_PLAY_SCREEN_DEFAULT, '')
    expect(cfg.setPlayScreenDefault).toHaveBeenLastCalledWith(null)
  })
})

describe('tray, autostart and appearance', () => {
  it('creates the tray, or removes it', async () => {
    await call(IpcChannels.CONFIG_SET_TRAY_ENABLED, true)
    expect(tray.createTray).toHaveBeenCalled()
    await call(IpcChannels.CONFIG_SET_TRAY_ENABLED, false)
    expect(tray.destroyTray).toHaveBeenCalled()
  })

  it('stores the autostart choice and applies it', async () => {
    await call(IpcChannels.CONFIG_SET_AUTOSTART, true, false, 'pl')
    expect(cfg.setAutostart).toHaveBeenCalledWith(true, false)
    expect(cfg.setAutostartPlaylistId).toHaveBeenCalledWith('pl')
    expect(autostart.setAutostartEnabled).toHaveBeenCalledWith(true, false)
  })

  it('leaves the autostart as it was when its entry cannot be written, a playlist needs no entry', async () => {
    spy(cfg.getAutostartEnabled).mockReturnValue(false)
    spy(cfg.getAutostartMinimized).mockReturnValue(false)
    spy(autostart.setAutostartEnabled).mockImplementation(() => { throw new Error('EACCES') })
    await expect(call(IpcChannels.CONFIG_SET_AUTOSTART, true, false, null)).rejects.toThrow('EACCES')
    expect(cfg.setAutostart).not.toHaveBeenCalled()
    await expect(call(IpcChannels.CONFIG_SET_AUTOSTART, false, false, 'pl')).resolves.toEqual({ ok: true })
    expect(cfg.setAutostartPlaylistId).toHaveBeenLastCalledWith('pl')
    spy(autostart.setAutostartEnabled).mockReset()
  })

  it('applies a new look live and returns it', async () => {
    spy(cfg.setAppearance).mockReturnValue({ theme: 'light' })
    await expect(call(IpcChannels.CONFIG_SET_APPEARANCE, { theme: 'light' })).resolves.toEqual({ theme: 'light' })
    expect(appearance.applyLiveAppearance).toHaveBeenCalledWith({ theme: 'light' })
  })

  it('refreshes the tray after a language change', async () => {
    await call(IpcChannels.CONFIG_SET_LANGUAGE, 'de')
    expect(cfg.setLanguagePreference).toHaveBeenCalledWith('de')
    expect(tray.refreshTray).toHaveBeenCalled()
  })
})

describe('display mode and engine flags', () => {
  it('starts over when the mode changes', async () => {
    await call(IpcChannels.CONFIG_SET_DISPLAY_MODE, 'perScreen')
    expect(playlist.stopPlaylist).toHaveBeenCalled()
    expect(display.resetDisplays).toHaveBeenCalled()
    expect(cfg.setDisplayMode).toHaveBeenCalledWith('perScreen')
  })

  it('leaves everything alone when the mode stays', async () => {
    await call(IpcChannels.CONFIG_SET_DISPLAY_MODE, 'shared')
    expect(playlist.stopPlaylist).not.toHaveBeenCalled()
    expect(cfg.setDisplayMode).not.toHaveBeenCalled()
  })

  it('pushes changed engine flags to the running engines', async () => {
    spy(cfg.getGlobalEngineFlags).mockReturnValue({ automute: false })
    await call(IpcChannels.CONFIG_SET_ENGINE_FLAGS, { automute: true })
    expect(cfg.setGlobalEngineFlags).toHaveBeenCalledWith({ automute: true })
    expect(display.pushToEngines).toHaveBeenCalledWith({ flags: { before: { automute: false }, after: { automute: true } } })
  })

  it('clamps the default volume and pushes it to wallpapers without their own', async () => {
    expect(await call(IpcChannels.CONFIG_SET_DEFAULT_WALLPAPER_VOLUME, 200.4)).toEqual({ ok: true })
    expect(cfg.setDefaultWallpaperVolume).toHaveBeenCalledWith(128)
    expect(display.pushToEngines).toHaveBeenCalledWith({ volume: 128 })
    expect(await call(IpcChannels.CONFIG_SET_DEFAULT_WALLPAPER_VOLUME, 'loud')).toEqual({ ok: false })
    expect(cfg.setDefaultWallpaperVolume).toHaveBeenCalledTimes(1)
  })

  it.each([
    [IpcChannels.CONFIG_SET_DEFAULT_FPS, 'setDefaultFps', 30],
    [IpcChannels.CONFIG_SET_RECOMMENDED_FPS, 'setRecommendedFpsEnabled', false],
    [IpcChannels.CONFIG_SET_RECOMMENDED_WEB_FPS, 'setRecommendedWebFpsEnabled', true]
  ] as const)('brings the FPS limit of %s to the running engines', async (channel, name, value) => {
    await call(channel, value)
    expect(display.pushToEngines).toHaveBeenCalledWith({ fps: true })
    expect(display.pushToEngines).toHaveBeenCalledAfter(spy(cfg[name]))
  })

  it('sends the FPS limit with a reset that changed it', async () => {
    spy(cfg.getDefaultFps).mockReturnValueOnce(30).mockReturnValue(null)
    await call(IpcChannels.CONFIG_RESET_ENGINE_SETTINGS)
    expect(display.pushToEngines).toHaveBeenCalledWith(expect.objectContaining({ fps: true }))

    spy(display.pushToEngines).mockClear()
    spy(cfg.getRecommendedFpsEnabled).mockReturnValueOnce(false).mockReturnValue(true)
    await call(IpcChannels.CONFIG_RESET_ENGINE_SETTINGS)
    expect(display.pushToEngines).toHaveBeenCalledWith(expect.objectContaining({ fps: true }))
  })

  it('resets the engine settings and sends flags, volume and audio as one push', async () => {
    spy(display.pushToEngines).mockResolvedValue(undefined)
    spy(cfg.getDefaultAudioSensitivity).mockReturnValue(1)
    spy(cfg.getGlobalEngineFlags).mockReturnValueOnce({ automute: false }).mockReturnValue({})
    spy(cfg.getDefaultWallpaperVolume).mockReturnValueOnce(0).mockReturnValue(15)
    await call(IpcChannels.CONFIG_RESET_ENGINE_SETTINGS)
    expect(cfg.resetEngineSettings).toHaveBeenCalled()
    expect(display.pushToEngines).toHaveBeenCalledTimes(1)
    expect(display.pushToEngines).toHaveBeenCalledWith({
      flags: { before: { automute: false }, after: {} },
      volume: 15,
      everywhere: { audioScreen: '', audioSensitivity: { '*': 1 } }
    })
    expect(lwe.hotswapLweSettings).not.toHaveBeenCalled()
  })

  it('leaves the volume out of the reset push when the default did not change', async () => {
    spy(display.pushToEngines).mockResolvedValue(undefined)
    spy(cfg.getDefaultWallpaperVolume).mockReturnValue(15)
    await call(IpcChannels.CONFIG_RESET_ENGINE_SETTINGS)
    expect(spy(display.pushToEngines).mock.calls[0][0].volume).toBeUndefined()
  })
})

describe('paths and libraries', () => {
  it('follows a new workshop folder', async () => {
    spy(await import('../services/workshop-lock.service').then((m) => m.onWorkshopPathChanged)).mockResolvedValue(undefined)
    await call(IpcChannels.CONFIG_SET_WORKSHOP_PATH, '/new')
    expect(cfg.setConfiguredWorkshopPath).toHaveBeenCalledWith('/new')
    expect(watcher.restartWatcher).toHaveBeenCalled()
  })

  it('cleans the extra libraries before storing them', async () => {
    await call(IpcChannels.CONFIG_SET_EXTRA_LIBRARIES, [
      { path: ' /a/b ', name: ' ' },
      { path: '', name: 'empty' },
      { path: '/c', name: ' C ' }
    ])
    expect(cfg.setExtraLibraries).toHaveBeenCalledWith([
      { path: '/a/b', name: 'b' },
      { path: '/c', name: 'C' }
    ])
    expect(watcher.restartWatcher).toHaveBeenCalled()
  })

  it('expands ~ and refuses folders that already have another job', async () => {
    spy(await import('../services/workshop-lock.service').then((m) => m.onWorkshopPathChanged)).mockResolvedValue(undefined)
    await call(IpcChannels.CONFIG_SET_WORKSHOP_PATH, '~/not-there-yet')
    expect(cfg.setConfiguredWorkshopPath).toHaveBeenCalledWith(path.join(os.homedir(), 'not-there-yet'))
    await expect(call(IpcChannels.CONFIG_SET_WORKSHOP_PATH, 'Steam')).rejects.toThrow('folderChoice.notAbsolute')

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wem-choice-'))
    const [real, alias, other] = ['real', 'alias', 'other'].map((name) => path.join(tmp, name))
    fs.mkdirSync(real)
    fs.mkdirSync(other)
    fs.symlinkSync(real, alias)
    spy(paths.getWorkshopPath).mockReturnValue(alias)
    await expect(call(IpcChannels.CONFIG_SET_BACKUP_PATH, real)).rejects.toThrow('folderChoice.isWorkshop')
    await expect(call(IpcChannels.CONFIG_SET_BACKUP_PATH, os.homedir())).rejects.toThrow('folderChoice.tooBroad')
    await expect(call(IpcChannels.CONFIG_SET_BACKUP_PATH, path.join(tmp, 'nope'))).rejects.toThrow('folderChoice.missing')
    spy(cfg.getExtraLibraries).mockReturnValue([{ path: other, name: 'o' }])
    await expect(call(IpcChannels.CONFIG_SET_BACKUP_PATH, other)).rejects.toThrow('folderChoice.isLibrary')
    spy(cfg.getExtraLibraries).mockReturnValue([])
    await call(IpcChannels.CONFIG_SET_BACKUP_PATH, other)
    expect(cfg.setConfiguredBackupPath).toHaveBeenCalledWith(other)

    spy(cfg.getConfiguredBackupPath).mockReturnValue(other)
    await expect(call(IpcChannels.CONFIG_SET_EXTRA_LIBRARIES, [{ path: other, name: 'o' }])).rejects.toThrow('folderChoice.isBackup')
    spy(cfg.getExtraLibraries).mockReturnValue([{ path: other, name: 'o' }])
    await call(IpcChannels.CONFIG_SET_EXTRA_LIBRARIES, [{ path: other, name: 'renamed' }])
    expect(cfg.setExtraLibraries).toHaveBeenLastCalledWith([{ path: other, name: 'renamed' }])
    fs.rmSync(tmp, { recursive: true, force: true })
  })

  it('returns the picked folder or null', async () => {
    dialogs.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: ['/x'] })
    await expect(call(IpcChannels.CONFIG_PICK_FOLDER, 'Pick')).resolves.toBe('/x')
    dialogs.showOpenDialog.mockResolvedValueOnce({ canceled: true, filePaths: [] })
    await expect(call(IpcChannels.CONFIG_PICK_FOLDER)).resolves.toBeNull()
    dialogs.showOpenDialog.mockResolvedValueOnce({ canceled: true, filePaths: [] })
    await expect(call(IpcChannels.CONFIG_PICK_FILE)).resolves.toBeNull()
    dialogs.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: ['/f.json'] })
    await expect(call(IpcChannels.CONFIG_PICK_FILE)).resolves.toBe('/f.json')
  })

  it('imports a WE config', async () => {
    spy(playlistTransfer.importWeConfig).mockResolvedValue({ folders: 2 })
    await expect(call(IpcChannels.CONFIG_IMPORT_WE, '/src.json')).resolves.toEqual({ folders: 2 })
    expect(playlistTransfer.importWeConfig).toHaveBeenCalledWith('/src.json')
  })

  it('creates a fresh config', async () => {
    spy(cfg.createFreshConfig).mockReturnValue('/fresh.json')
    await expect(call(IpcChannels.CONFIG_CREATE_FRESH)).resolves.toEqual({ configPath: '/fresh.json' })
  })
})

describe('Steam block and LED devices', () => {
  it('saves the block before it drops the connection', async () => {
    await call('config:set-steam-blocked', true)
    expect(cfg.setSteamBlocked).toHaveBeenCalledWith(true)
    expect(steam.applySteamBlock).toHaveBeenCalledAfter(spy(cfg.setSteamBlocked))
  })

  it('lists the devices with what the engine can do', async () => {
    expect(await call('config:list-led-devices', '127.0.0.1:6742')).toEqual({ names: ['Mouse'], supported: true })
  })
})
