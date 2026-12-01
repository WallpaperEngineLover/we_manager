import { beforeEach, describe, expect, it, vi } from 'vitest'
import { IpcChannels } from '@shared/ipc-channels'

type Handler = (...args: unknown[]) => Promise<unknown>
const handlers = new Map<string, Handler>()
const dialogs = vi.hoisted(() => ({ open: vi.fn<(win: unknown, opts: unknown) => Promise<{ canceled: boolean; filePaths: string[] }>>() }))

vi.mock('electron', () => ({
  ipcMain: { handle: (c: string, fn: Handler) => handlers.set(c, fn) },
  dialog: { showOpenDialog: dialogs.open },
  BrowserWindow: { getFocusedWindow: () => null }
}))
vi.mock('../services/lwe-binary', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/lwe-deps', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/lwe-install', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/lwe-launch', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/lwe-instances', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/lwe-features', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/lwe-hotswap', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/lwe-list', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/lwe-prebuilt.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/lwe-libnode.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/fonts.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/display.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/playlist-player.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/kill-all.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/wallpaper.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/update.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../utils/platform', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/shortcuts.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../utils/video', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../i18n', async () => (await import('../test-utils/autoMock')).auto({ t: (k: string) => k }))

const { spy } = await import('../test-utils/autoMock')
const binary = await import('../services/lwe-binary')
const deps = await import('../services/lwe-deps')
const install = await import('../services/lwe-install')
const launch = await import('../services/lwe-launch')
const instances = await import('../services/lwe-instances')
const hotswap = await import('../services/lwe-hotswap')
const list = await import('../services/lwe-list')
const prebuilt = await import('../services/lwe-prebuilt.service')
const fonts = await import('../services/fonts.service')
const display = await import('../services/display.service')
const playlist = await import('../services/playlist-player.service')
const wallpaper = await import('../services/wallpaper.service')
const update = await import('../services/update.service')
const video = await import('../utils/video')
const { registerLweHandlers } = await import('./lwe.handlers')

const win = {} as never
registerLweHandlers(win)
const call = async (channel: string, ...args: unknown[]) => handlers.get(channel)!({}, ...args)

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

describe('lists that fail softly', () => {
  it.each([
    [IpcChannels.LWE_LIST_OBJECTS, 'listLweObjects'],
    [IpcChannels.LWE_LIST_PROPERTIES, 'listLweProperties'],
    [IpcChannels.LWE_LIST_AUDIO_OBJECTS, 'listLweAudioObjects'],
    [IpcChannels.LWE_LIST_EFFECTS, 'listLweEffects'],
    [IpcChannels.LWE_LIST_FONTS, 'listLweFonts']
  ] as const)('%s returns the list, or nothing on an error', async (channel, name) => {
    spy((list as never)[name]).mockResolvedValueOnce([{ id: 1 }])
    await expect(call(channel, '/w')).resolves.toEqual([{ id: 1 }])
    spy((list as never)[name]).mockRejectedValueOnce(new Error('bad'))
    await expect(call(channel, '/w')).resolves.toEqual([])
  })

  it('returns no audio inputs on an error', async () => {
    spy(list.listAudioInputs).mockRejectedValue(new Error('x'))
    await expect(call(IpcChannels.LWE_LIST_AUDIO_INPUTS)).resolves.toEqual([])
  })
})

describe('install and update', () => {
  it('refreshes the environment and update status after an install', async () => {
    spy(binary.getLweStatus).mockReturnValue({ installed: true })
    await expect(call(IpcChannels.LWE_INSTALL)).resolves.toEqual({ installed: true })
    expect(install.installLwe).toHaveBeenCalledWith(win)
    expect(wallpaper.invalidateEnvCache).toHaveBeenCalled()
    expect(update.refreshEngineUpdate).toHaveBeenCalled()
  })

  it('installs a prebuilt release by tag and rejects a bad tag', async () => {
    await call(IpcChannels.LWE_INSTALL_PREBUILT, 'v1')
    expect(prebuilt.installLwePrebuilt).toHaveBeenCalledWith(win, 'v1')
    await expect(call(IpcChannels.LWE_INSTALL_PREBUILT, 5)).rejects.toThrow(/release tag/)
  })

  it('refreshes after an uninstall and returns its result', async () => {
    spy(install.uninstallLwe).mockResolvedValue({ ok: true })
    await expect(call(IpcChannels.LWE_UNINSTALL)).resolves.toEqual({ ok: true })
    expect(update.refreshEngineUpdate).toHaveBeenCalled()
  })

  it('reports whether the dependency installs worked', async () => {
    spy(deps.installLweDeps).mockResolvedValue(true)
    await expect(call(IpcChannels.LWE_INSTALL_DEPS)).resolves.toEqual({ ok: true })
  })
})

describe('running the engine', () => {
  it('launches and says whether it runs', async () => {
    spy(instances.isLweRunning).mockReturnValue(true)
    await expect(call(IpcChannels.LWE_LAUNCH, '/w', { screen: 'DP-1' })).resolves.toEqual({ ok: true, running: true })
    expect(launch.launchLweAsync).toHaveBeenCalledWith('/w', { screen: 'DP-1' })
  })

  it('stops the playlist and the displays', async () => {
    await expect(call(IpcChannels.LWE_STOP)).resolves.toEqual({ ok: true })
    expect(playlist.stopPlaylist).toHaveBeenCalled()
    expect(display.stopDisplay).toHaveBeenCalled()
  })

  it('hotswaps for the wallpaper being edited', async () => {
    spy(hotswap.hotswapLweSettings).mockResolvedValue(true)
    await expect(call(IpcChannels.LWE_HOTSWAP_SETTINGS, { volume: 1 }, '/w')).resolves.toEqual({ ok: true })
    expect(hotswap.hotswapLweSettings).toHaveBeenCalledWith({ volume: 1 }, { wallpaperPath: '/w' })
  })
})

describe('fonts and shortcuts', () => {
  it('adds the picked fonts', async () => {
    dialogs.open.mockResolvedValue({ canceled: false, filePaths: ['/a.ttf'] })
    spy(fonts.addUserFonts).mockReturnValue({ added: ['a'], rejected: [] })
    spy(fonts.listUserFonts).mockReturnValue(['a'])
    await expect(call(IpcChannels.FONTS_ADD)).resolves.toEqual({ added: ['a'], rejected: [], fonts: ['a'] })
  })

  it('adds nothing when the dialog is cancelled', async () => {
    dialogs.open.mockResolvedValue({ canceled: true, filePaths: [] })
    spy(fonts.listUserFonts).mockReturnValue([])
    await expect(call(IpcChannels.FONTS_ADD)).resolves.toEqual({ added: [], rejected: [], fonts: [] })
    expect(fonts.addUserFonts).not.toHaveBeenCalled()
  })

  it('removes a font and returns the list', async () => {
    spy(fonts.listUserFonts).mockReturnValue(['b'])
    await expect(call(IpcChannels.FONTS_REMOVE, 'a')).resolves.toEqual(['b'])
    expect(fonts.removeUserFont).toHaveBeenCalledWith('a')
  })

  it('picks a file or a folder for a shortcut', async () => {
    dialogs.open.mockResolvedValue({ canceled: false, filePaths: ['/x'] })
    await expect(call(IpcChannels.LWE_PICK_SHORTCUT_PATH, 'directory')).resolves.toBe('/x')
    expect(dialogs.open.mock.calls[0][1]).toMatchObject({ properties: ['openDirectory'] })
    dialogs.open.mockResolvedValue({ canceled: true, filePaths: [] })
    await expect(call(IpcChannels.LWE_PICK_SHORTCUT_PATH, 'file')).resolves.toBeNull()
  })
})

describe('video duration', () => {
  it('measures the wallpaper video, or gives null', async () => {
    spy(video.findWallpaperVideoFile).mockReturnValueOnce('/w/v.mp4')
    spy(video.getVideoDurationSec).mockResolvedValueOnce(12)
    await expect(call(IpcChannels.LWE_VIDEO_DURATION, '/w', 'project.json')).resolves.toBe(12)
    spy(video.findWallpaperVideoFile).mockReturnValueOnce('/w/v.mp4')
    spy(video.getVideoDurationSec).mockResolvedValueOnce(undefined)
    await expect(call(IpcChannels.LWE_VIDEO_DURATION, '/w')).resolves.toBeNull()
    spy(video.findWallpaperVideoFile).mockReturnValueOnce(undefined)
    await expect(call(IpcChannels.LWE_VIDEO_DURATION, '/w')).resolves.toBeNull()
  })
})
