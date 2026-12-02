import * as os from 'os'
import * as path from 'path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { IpcChannels } from '@shared/ipc-channels'

type Handler = (...args: unknown[]) => unknown
const handlers = new Map<string, Handler>()
const el = vi.hoisted(() => ({
  open: vi.fn<(...args: unknown[]) => Promise<{ canceled: boolean; filePaths: string[] }>>(),
  save: vi.fn<(...args: unknown[]) => Promise<{ canceled: boolean; filePath?: string }>>(),
  showItem: vi.fn<(p: string) => void>(),
  on: vi.fn<(event: string, cb: () => void) => void>(),
  focused: { value: null as unknown }
}))
const fsMock = vi.hoisted(() => ({ writeFileSync: vi.fn<(p: string, data: string) => void>() }))

vi.mock('electron', () => ({
  ipcMain: { handle: (c: string, fn: Handler) => handlers.set(c, fn) },
  dialog: { showOpenDialog: el.open, showSaveDialog: el.save },
  shell: { showItemInFolder: el.showItem },
  app: { on: el.on },
  BrowserWindow: { getFocusedWindow: () => el.focused.value }
}))
vi.mock('fs', async (orig) => ({ ...(await orig<typeof import('fs')>()), writeFileSync: fsMock.writeFileSync }))
vi.mock('../services/wallpaper.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/library.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/wallpaper-state.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/playlist-player.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/display.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/config.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/thumbnail.service', async () => (await import('../test-utils/autoMock')).auto({ IMAGE_EXTENSIONS: ['.png', '.jpg'] }))
vi.mock('../services/backup.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/workshop-verify.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/library-transfer.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/playlist.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/playlist-transfer.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/app-rules.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/profile.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/rule-actions.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/schedule.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/diagnostics.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/graphics.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/video-tools.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/update.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/lwe-prebuilt.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../utils/audio-activity', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../i18n', async () => (await import('../test-utils/autoMock')).auto({ t: (k: string) => k }))
vi.mock('../services/diagnostics.service', async () => {
  const { auto } = await import('../test-utils/autoMock')
  class NoEngineRunningError extends Error {}
  return auto({ NoEngineRunningError })
})

const { spy } = await import('../test-utils/autoMock')
const wallpaperSvc = await import('../services/wallpaper.service')
const library = await import('../services/library.service')
const state = await import('../services/wallpaper-state.service')
const player = await import('../services/playlist-player.service')
const display = await import('../services/display.service')
const config = await import('../services/config.service')
const thumbs = await import('../services/thumbnail.service')
const backup = await import('../services/backup.service')
const verify = await import('../services/workshop-verify.service')
const transfer = await import('../services/library-transfer.service')
const playlists = await import('../services/playlist.service')
const playlistTransfer = await import('../services/playlist-transfer.service')
const appRules = await import('../services/app-rules.service')
const profiles = await import('../services/profile.service')
const ruleActions = await import('../services/rule-actions.service')
const schedule = await import('../services/schedule.service')
const diagnostics = await import('../services/diagnostics.service')
const tools = await import('../services/video-tools.service')
const updates = await import('../services/update.service')
const prebuilt = await import('../services/lwe-prebuilt.service')

const { registerWallpaperHandlers } = await import('./wallpaper.handlers')
const { registerLibraryHandlers } = await import('./library.handlers')
const { registerPlaylistHandlers } = await import('./playlist.handlers')
const { registerFolderHandlers } = await import('./folders.handlers')
const { registerAppRuleHandlers } = await import('./app-rules.handlers')
const { registerDiagnosticsHandlers } = await import('./diagnostics.handlers')
const { registerVideoToolsHandlers } = await import('./video-tools.handlers')
const { registerUpdateHandlers } = await import('./update.handlers')

const send = vi.fn<(channel: string) => void>()
const navigationListeners: ((d: unknown) => void)[] = []
const win = { isDestroyed: () => false, webContents: { send, on: (_e: string, cb: (d: unknown) => void) => { navigationListeners.push(cb) } } } as never
registerWallpaperHandlers()
registerLibraryHandlers(win)
registerPlaylistHandlers()
registerFolderHandlers()
registerAppRuleHandlers()
registerDiagnosticsHandlers(win)
registerVideoToolsHandlers(win)
registerUpdateHandlers()
const call = async (channel: string, ...args: unknown[]) => handlers.get(channel)!({}, ...args)

beforeEach(() => {
  vi.clearAllMocks()
  el.focused.value = null
})

describe('wallpaper handlers', () => {
  const wallpaper = { id: '1', appliedCount: 2 }

  it('returns the active wallpaper or null', async () => {
    spy(state.getActiveWallpaperId).mockReturnValueOnce('1')
    spy(library.getWallpaper).mockReturnValueOnce(wallpaper)
    await expect(call(IpcChannels.WALLPAPER_GET_ACTIVE)).resolves.toBe(wallpaper)
    spy(state.getActiveWallpaperId).mockReturnValueOnce(null)
    await expect(call(IpcChannels.WALLPAPER_GET_ACTIVE)).resolves.toBeNull()
  })

  it('applies a wallpaper, releases the playlist screens and counts the use', async () => {
    spy(library.getWallpaper).mockReturnValue(wallpaper)
    spy(display.expandScreen).mockReturnValue(['DP-1', 'DP-2'])
    spy(display.showWallpaper).mockResolvedValue('/applied')
    spy(display.isShownOn).mockReturnValue(true)
    await expect(call(IpcChannels.WALLPAPER_APPLY, { wallpaperId: '1', screen: '*', backend: 'auto' })).resolves.toEqual({ ok: true, appliedPath: '/applied' })
    expect(player.releasePlaylistScreen).toHaveBeenCalledTimes(2)
    expect(library.updateWallpaper).toHaveBeenCalledWith('1', expect.objectContaining({ appliedCount: 3 }))
  })

  it('does not count a wallpaper that did not end up on the screen', async () => {
    spy(library.getWallpaper).mockReturnValue(wallpaper)
    spy(display.expandScreen).mockReturnValue([])
    spy(display.isShownOn).mockReturnValue(false)
    await call(IpcChannels.WALLPAPER_APPLY, { wallpaperId: '1', screen: 'DP-1' })
    expect(library.updateWallpaper).not.toHaveBeenCalled()
  })

  it('refuses an unknown wallpaper', async () => {
    spy(library.getWallpaper).mockReturnValue(undefined)
    await expect(call(IpcChannels.WALLPAPER_APPLY, { wallpaperId: 'x' })).rejects.toThrow(/not found/)
    await expect(call(IpcChannels.WALLPAPER_SHOW_SPAN, 'x', [])).rejects.toThrow(/not found/)
  })

  it('stops the screens it names', async () => {
    spy(display.expandScreen).mockReturnValue(['DP-1'])
    await expect(call(IpcChannels.WALLPAPER_STOP, 'DP-1')).resolves.toEqual({ ok: true })
    expect(player.releasePlaylistScreen).toHaveBeenCalledWith('DP-1')
    expect(display.stopDisplay).toHaveBeenCalledWith('DP-1')
  })

  it('spans a wallpaper and counts it only when it was shown', async () => {
    spy(library.getWallpaper).mockReturnValue(wallpaper)
    spy(display.showSpan).mockResolvedValueOnce(false)
    await expect(call(IpcChannels.WALLPAPER_SHOW_SPAN, '1', ['A', 'B'])).resolves.toEqual({ ok: false })
    spy(display.showSpan).mockImplementationOnce(async (_w: unknown, _s: unknown, opts: { beforeLaunch: (g: string[]) => void }) => {
      opts.beforeLaunch(['A', 'B'])
      return true
    })
    await expect(call(IpcChannels.WALLPAPER_SHOW_SPAN, '1', ['A', 'B'])).resolves.toEqual({ ok: true })
    expect(library.updateWallpaper).toHaveBeenCalledTimes(1)
    expect(player.releasePlaylistScreen).toHaveBeenCalledTimes(2)
  })

  it('stores a split and shows it', async () => {
    await call(IpcChannels.WALLPAPER_SET_SPLIT, 'DP-1', null)
    expect(config.setSplitScreen).toHaveBeenCalledWith('DP-1', null)
    spy(display.showSplitScreen).mockImplementationOnce(async (_s: string, release: () => void) => { release() })
    await call(IpcChannels.WALLPAPER_SHOW_SPLIT, 'DP-1')
    expect(player.releasePlaylistScreen).toHaveBeenCalledWith('DP-1')
  })

  it('releases only the first screen for a test launch', async () => {
    spy(display.expandScreen).mockReturnValue(['A', 'B'])
    await call(IpcChannels.WALLPAPER_TEST_LAUNCH, '1', '*')
    expect(player.releasePlaylistScreen).toHaveBeenCalledTimes(1)
    expect(display.testFreshLaunch).toHaveBeenCalledWith('1', '*')
  })

  it('picks a thumbnail with or without a focused window', async () => {
    el.open.mockResolvedValue({ canceled: false, filePaths: ['/t.png'] })
    spy(thumbs.useThumbnailFile).mockResolvedValue('thumb')
    await expect(call(IpcChannels.WALLPAPER_PICK_THUMBNAIL, '1')).resolves.toBe('thumb')
    expect(el.open.mock.calls[0]).toHaveLength(1)
    el.focused.value = { win: true }
    await call(IpcChannels.WALLPAPER_PICK_THUMBNAIL, '1')
    expect(el.open.mock.calls[1]).toHaveLength(2)
    el.open.mockResolvedValue({ canceled: true, filePaths: [] })
    await expect(call(IpcChannels.WALLPAPER_PICK_THUMBNAIL, '1')).resolves.toBeNull()
  })

  it('forwards the simple reads', async () => {
    spy(wallpaperSvc.detectEnvironment).mockReturnValue('env')
    await expect(call(IpcChannels.WALLPAPER_DETECT_ENV)).resolves.toBe('env')
    await call(IpcChannels.WALLPAPER_GENERATE_THUMBNAIL, '1')
    expect(thumbs.generateThumbnail).toHaveBeenCalledWith('1')
    await call(IpcChannels.WALLPAPER_DELETE_THUMBNAIL, '1')
    expect(thumbs.deleteThumbnail).toHaveBeenCalledWith('1')
  })
})

describe('library handlers', () => {
  it('probes the durations of the wallpapers that exist', async () => {
    spy(library.getWallpaper).mockImplementation((id: string) => (id === 'a' ? { id } : undefined))
    await call(IpcChannels.LIBRARY_PROBE_DURATIONS, ['a', 'b'])
    expect(library.probeMissingDurations).toHaveBeenCalledWith([{ id: 'a' }])
  })

  it('returns the changed wallpaper after an update or a tag change', async () => {
    spy(library.getWallpaper).mockReturnValue({ id: 'a' })
    await expect(call(IpcChannels.LIBRARY_UPDATE, 'a', { title: 'x' })).resolves.toEqual({ id: 'a' })
    expect(library.updateWallpaper).toHaveBeenCalledWith('a', { title: 'x' })
    await call(IpcChannels.LIBRARY_ADD_TAG, 'a', 't')
    expect(library.addTag).toHaveBeenCalledWith('a', 't')
    await call(IpcChannels.LIBRARY_REMOVE_TAG, 'a', 't')
    expect(library.removeTag).toHaveBeenCalledWith('a', 't')
  })

  it('restores stashes, scans and then checks the backups', async () => {
    const order: string[] = []
    spy(verify.restoreRepairStashes).mockImplementation(async () => { order.push('stash') })
    spy(library.scanLibrary).mockImplementation(async () => { order.push('scan'); return { imported: 1 } })
    spy(backup.checkOutdatedBackups).mockImplementation(async () => { order.push('backups') })
    await expect(call(IpcChannels.LIBRARY_SCAN)).resolves.toEqual({ imported: 1 })
    expect(order).toEqual(['stash', 'scan', 'backups'])
  })

  it('searches by text and transfers with the window', async () => {
    await call(IpcChannels.LIBRARY_SEARCH, 'cat')
    expect(library.getAllWallpapers).toHaveBeenCalledWith({ searchText: 'cat' })
    await call(IpcChannels.LIBRARY_TRANSFER, ['1'], '/lib', 'copy')
    expect(transfer.transferWallpapers).toHaveBeenCalledWith(['1'], '/lib', 'copy', win)
    await call(IpcChannels.LIBRARY_DELETE, '1')
    expect(library.deleteWallpaper).toHaveBeenCalledWith('1')
    await call(IpcChannels.LIBRARY_CHECK_UNAVAILABLE)
    expect(library.checkUnavailableWallpapers).toHaveBeenCalledWith(true)
  })
})

describe('playlist handlers', () => {
  it('stops the screens that play a deleted playlist', async () => {
    spy(player.getPlaybackStates).mockReturnValue([{ playlistId: 'p', screen: 'A' }, { playlistId: 'q', screen: 'B' }])
    await expect(call(IpcChannels.PLAYLIST_DELETE, 'p')).resolves.toEqual({ ok: true })
    expect(player.stopPlaylist).toHaveBeenCalledTimes(1)
    expect(player.stopPlaylist).toHaveBeenCalledWith('A')
    expect(playlists.deletePlaylist).toHaveBeenCalledWith('p')
  })

  it('restores playlists from the saved config', async () => {
    spy(playlistTransfer.restoreFolderPlaylists).mockReturnValue('restored')
    spy(config.getWeConfigPath).mockReturnValue('/saved.json')
    await expect(call(IpcChannels.PLAYLIST_RESTORE_FOLDERS, true)).resolves.toBe('restored')
    expect(playlistTransfer.restoreFolderPlaylists).toHaveBeenCalledWith('/saved.json', true)
  })

  it('imports the file picked in the dialog', async () => {
    spy(playlistTransfer.importPlaylistFile).mockReturnValue('report')
    el.open.mockResolvedValueOnce({ canceled: false, filePaths: ['/p.json'] })
    await expect(call(IpcChannels.PLAYLIST_IMPORT_FILE)).resolves.toBe('report')
    expect(playlistTransfer.importPlaylistFile).toHaveBeenCalledWith('/p.json')
    el.open.mockResolvedValueOnce({ canceled: true, filePaths: [] })
    await expect(call(IpcChannels.PLAYLIST_IMPORT_FILE)).resolves.toBeNull()
  })

  it('exports to the file picked, under a safe default name', async () => {
    spy(playlists.getPlaylist).mockReturnValue({ id: 'p', title: '../a/b' })
    spy(playlistTransfer.exportPlaylist).mockReturnValue('done')
    el.save.mockResolvedValueOnce({ canceled: false, filePath: '/out.json' })
    await expect(call(IpcChannels.PLAYLIST_EXPORT_FILE, 'p', 'we-manager')).resolves.toBe('done')
    expect(playlistTransfer.exportPlaylist).toHaveBeenCalledWith('p', 'we-manager', '/out.json')
    expect((el.save.mock.calls.at(-1)![1] as { defaultPath: string }).defaultPath).toBe(path.join(os.homedir(), '_a_b.json'))
    el.save.mockResolvedValueOnce({ canceled: true })
    await expect(call(IpcChannels.PLAYLIST_EXPORT_FILE, 'p', 'wallpaper-engine')).resolves.toBeNull()
    spy(playlists.getPlaylist).mockReturnValue(null)
    await expect(call(IpcChannels.PLAYLIST_EXPORT_FILE, 'x', 'we-manager')).resolves.toBeNull()
  })

  it.each([
    [IpcChannels.PLAYLIST_UPDATE_SETTINGS, 'updatePlaylistSettings', ['p', { randomize: true }]],
    [IpcChannels.PLAYLIST_ADD_ITEMS, 'addItemsToPlaylist', ['p', ['1']]],
    [IpcChannels.PLAYLIST_REMOVE_ITEMS, 'removeItemsFromPlaylist', ['p', ['1']]],
    [IpcChannels.PLAYLIST_REORDER_ITEMS, 'reorderPlaylistItems', ['p', ['2', '1']]],
    [IpcChannels.PLAYLIST_UPDATE_ITEM, 'updatePlaylistItem', ['p', '1', { volume: 3 }]]
  ] as const)('%s edits the playlist and tells the player', async (channel, name, args) => {
    spy((playlists as never)[name]).mockReturnValue('updated')
    await expect(call(channel, ...args)).resolves.toBe('updated')
    expect(player.playlistEdited).toHaveBeenCalledWith('p')
  })

  it('forwards the playback controls', async () => {
    await call(IpcChannels.PLAYLIST_START, 'p', 'A')
    expect(player.startPlaylist).toHaveBeenCalledWith('p', 'A')
    await call(IpcChannels.PLAYLIST_PLAY_ITEM, 'p', '1', 'A')
    expect(player.playItem).toHaveBeenCalledWith('p', '1', 'A')
    for (const [channel, fn] of [
      [IpcChannels.PLAYLIST_STOP, 'stopPlaylist'], [IpcChannels.PLAYLIST_PAUSE, 'pausePlaylist'], [IpcChannels.PLAYLIST_RESUME, 'resumePlaylist'],
      [IpcChannels.PLAYLIST_NEXT, 'nextItem'], [IpcChannels.PLAYLIST_PREVIOUS, 'previousItem']
    ] as const) {
      await call(channel, 'A')
      expect(spy((player as never)[fn])).toHaveBeenCalledWith('A')
    }
    await call(IpcChannels.PLAYLIST_GET_ALL)
    await call(IpcChannels.PLAYLIST_GET_ONE, 'p')
    await call(IpcChannels.PLAYLIST_CREATE, 'T')
    await call(IpcChannels.PLAYLIST_RENAME, 'p', 'N')
    await call(IpcChannels.PLAYLIST_GET_STATE)
    expect(playlists.createPlaylist).toHaveBeenCalledWith('T')
    expect(playlists.renamePlaylist).toHaveBeenCalledWith('p', 'N')
  })
})

describe('folder handlers', () => {
  it('forwards every folder call', async () => {
    await call(IpcChannels.FOLDERS_GET_ALL)
    await call(IpcChannels.FOLDERS_CREATE, 'T', 'parent')
    await call(IpcChannels.FOLDERS_RENAME, 'f', 'N')
    await call(IpcChannels.FOLDERS_ADD_ITEMS, 'f', ['1'])
    await call(IpcChannels.FOLDERS_REMOVE_ITEMS, 'f', ['1'])
    expect(library.createFolder).toHaveBeenCalledWith('T', 'parent')
    expect(library.renameFolder).toHaveBeenCalledWith('f', 'N')
    expect(library.addItemsToFolder).toHaveBeenCalledWith('f', ['1'])
    expect(library.removeItemsFromFolder).toHaveBeenCalledWith('f', ['1'])
    await expect(call(IpcChannels.FOLDERS_DELETE, 'f')).resolves.toEqual({ ok: true })
    spy(library.cleanupFolders).mockReturnValue(4)
    await expect(call(IpcChannels.FOLDERS_CLEANUP)).resolves.toEqual({ removed: 4 })
  })
})

describe('app rule and profile handlers', () => {
  it('disables the rules that load a deleted profile', async () => {
    spy(appRules.getAppRules).mockReturnValue([
      { id: 'a', enabled: true, action: { type: 'profile', profileId: 'p' } },
      { id: 'b', enabled: false, action: { type: 'profile', profileId: 'p' } },
      { id: 'c', enabled: true, action: { type: 'profile', profileId: 'other' } },
      { id: 'd', enabled: true, action: { type: 'stop' } }
    ])
    spy(schedule.getScheduleRules).mockReturnValue([{ id: 's', enabled: true, action: { type: 'profile', profileId: 'p' } }])
    await expect(call(IpcChannels.PROFILES_DELETE, 'p')).resolves.toEqual({ ok: true, disabled: 2 })
    expect(appRules.saveAppRule).toHaveBeenCalledWith(expect.objectContaining({ id: 'a', enabled: false }))
    expect(schedule.saveScheduleRule).toHaveBeenCalledWith(expect.objectContaining({ id: 's', enabled: false }))
    expect(profiles.deleteProfile).toHaveBeenCalledWith('p')
  })

  it('forwards the rest', async () => {
    await call(IpcChannels.APP_RULES_SAVE, { name: 'r' })
    expect(appRules.saveAppRule).toHaveBeenCalledWith({ name: 'r' })
    await expect(call(IpcChannels.APP_RULES_DELETE, 'a')).resolves.toEqual({ ok: true })
    await call(IpcChannels.PROFILES_CAPTURE, 'N')
    expect(profiles.captureProfile).toHaveBeenCalledWith('N')
    await expect(call(IpcChannels.PROFILES_APPLY, 'p')).resolves.toEqual({ ok: true })
    expect(ruleActions.applyProfile).toHaveBeenCalledWith('p')
    await call(IpcChannels.APP_RULES_GET_ALL)
    await call(IpcChannels.APP_RULES_ACTIVE)
    await call(IpcChannels.APP_RULES_AUDIO_AVAILABLE)
    await call(IpcChannels.PROFILES_GET_ALL)
  })
})

describe('diagnostics handlers', () => {
  it('tells the window when crash marks were reset', async () => {
    spy(library.resetAllCompat).mockReturnValue(2)
    await expect(call(IpcChannels.DIAGNOSTICS_RESET_CRASHES)).resolves.toBe(2)
    expect(send).toHaveBeenCalled()
    send.mockClear()
    spy(library.resetAllCompat).mockReturnValue(0)
    await call(IpcChannels.DIAGNOSTICS_RESET_CRASHES)
    expect(send).not.toHaveBeenCalled()
  })

  it('saves the report where the user chose', async () => {
    spy(diagnostics.collectDiagnostics).mockResolvedValue('REPORT')
    el.save.mockResolvedValue({ canceled: false, filePath: '/out.txt' })
    await expect(call(IpcChannels.DIAGNOSTICS_COLLECT)).resolves.toEqual({ status: 'saved', path: '/out.txt' })
    expect(fsMock.writeFileSync).toHaveBeenCalledWith('/out.txt', 'REPORT')
    expect(el.showItem).toHaveBeenCalledWith('/out.txt')
  })

  it('does not write when the dialog is cancelled', async () => {
    spy(diagnostics.collectDiagnostics).mockResolvedValue('REPORT')
    el.save.mockResolvedValue({ canceled: true })
    await expect(call(IpcChannels.DIAGNOSTICS_COLLECT)).resolves.toEqual({ status: 'cancelled' })
    expect(fsMock.writeFileSync).not.toHaveBeenCalled()
  })

  it('reports that no engine is running and lets other errors through', async () => {
    const NoEngine = (diagnostics as unknown as { NoEngineRunningError: new () => Error }).NoEngineRunningError
    spy(diagnostics.collectDiagnostics).mockRejectedValueOnce(new NoEngine())
    await expect(call(IpcChannels.DIAGNOSTICS_COLLECT)).resolves.toEqual({ status: 'no-engine' })
    spy(diagnostics.collectDiagnostics).mockRejectedValueOnce(new Error('boom'))
    await expect(call(IpcChannels.DIAGNOSTICS_COLLECT)).rejects.toThrow('boom')
    spy(diagnostics.collectDiagnostics).mockResolvedValue('R')
    el.save.mockResolvedValue({ canceled: true })
    await expect(call(IpcChannels.DIAGNOSTICS_COLLECT)).resolves.toEqual({ status: 'cancelled' })
  })
})

describe('video tools and update handlers', () => {
  it('forwards the video tool calls and answers ok', async () => {
    await expect(call(IpcChannels.VIDEO_TOOLS_DOWNLOAD)).resolves.toEqual({ ok: true })
    await expect(call(IpcChannels.VIDEO_TOOLS_REMOVE)).resolves.toEqual({ ok: true })
    await expect(call(IpcChannels.VIDEO_TOOLS_CANCEL)).resolves.toEqual({ ok: true })
    await expect(call(IpcChannels.VIDEO_TOOLS_FINISH, '1', true)).resolves.toEqual({ ok: true })
    expect(tools.finishOptimize).toHaveBeenCalledWith('1', true)
    await call(IpcChannels.VIDEO_TOOLS_QUICK, ['1'], true)
    expect(tools.quickOptimize).toHaveBeenCalledWith(['1'], win, true)
    await call(IpcChannels.VIDEO_TOOLS_QUICK, ['1'], 'yes')
    expect(tools.quickOptimize).toHaveBeenLastCalledWith(['1'], win, false)
    await call(IpcChannels.VIDEO_TOOLS_SET_SETTINGS, { crf: 3 })
    expect(config.setVideoToolSettings).toHaveBeenCalledWith({ crf: 3 })
    await call(IpcChannels.VIDEO_TOOLS_STATUS)
    await call(IpcChannels.VIDEO_TOOLS_PROBE, '1')
    await call(IpcChannels.VIDEO_TOOLS_START, '1', {})
    await call(IpcChannels.VIDEO_TOOLS_GET_SETTINGS)
    await call(IpcChannels.VIDEO_TOOLS_QUICK_TRIMS, ['1'])
  })

  it('abandons a running optimize when the page navigates away', () => {
    const onNavigate = navigationListeners[0]
    onNavigate({ isMainFrame: true, isSameDocument: false })
    expect(tools.abandonOptimize).toHaveBeenCalledTimes(1)
    onNavigate({ isMainFrame: true, isSameDocument: true })
    onNavigate({ isMainFrame: false, isSameDocument: false })
    expect(tools.abandonOptimize).toHaveBeenCalledTimes(1)
  })

  it('lists versions only for the app and the engine', async () => {
    await call(IpcChannels.UPDATES_VERSIONS, 'app')
    expect(updates.listVersions).toHaveBeenCalledWith('app', undefined)
    await call(IpcChannels.UPDATES_VERSIONS, 'engine')
    expect(updates.listVersions).toHaveBeenLastCalledWith('engine', prebuilt.hasPrebuiltAsset)
    await expect(call(IpcChannels.UPDATES_VERSIONS, 'other')).rejects.toThrow(/Unknown update target/)
  })

  it('forwards the other update calls', async () => {
    await call(IpcChannels.UPDATES_STATUS)
    await call(IpcChannels.UPDATES_SET_CHECKS, { app: true })
    await call(IpcChannels.UPDATES_CHECK)
    await call(IpcChannels.UPDATES_DISMISS, 'app', '1.0', true)
    await call(IpcChannels.UPDATES_INSTALL_APP, 'v1')
    await call(IpcChannels.UPDATES_RESTART)
    expect(updates.dismissUpdate).toHaveBeenCalledWith('app', '1.0', true)
    expect(updates.installAppUpdate).toHaveBeenCalledWith('v1')
    expect(updates.restartApp).toHaveBeenCalled()
  })
})
