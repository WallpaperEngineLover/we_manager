import { app, BrowserWindow, dialog, net, protocol, session, shell } from 'electron'
import path from 'path'
import { pathToFileURL } from 'url'
import { IpcChannels } from '@shared/ipc-channels'
import { isSteamRunning, startUserListSync, onFailedVotesChange, onFavoriteStatusChange, bindSteamToWindow } from './services/steam.service'
import { rememberPlaylistFolders } from './services/playlist-transfer.service'
import { initLibrary, checkUnavailableWallpapers, backfillResolutions, onHdrDetected, onVideoDurationsChanged, queueHdrCheck } from './services/library.service'
import { startWatcher } from './services/watcher.service'
import { initWorkshopLock, checkSteamChanges, retryUnfinished } from './services/workshop-lock.service'
import { checkOutdatedBackups, recoverInterruptedCopiesIn } from './services/backup.service'
import { registerAllHandlers } from './ipc'
import { holdLaunchIntent, parseLaunchIntent, takeLaunchIntent, type LaunchIntent } from './utils/launchIntent'
import { applyEditorWallpaper } from './services/editor-apply.service'
import { installVideoCli, VIDEO_CLI_NAME } from './utils/editorTools'
import { flushDurationCache } from './utils/videoDurationCache'
import { setVideoProbe } from './utils/video'
import { probeFile } from './services/video-tools.service'
import { initDesktopIcons, cleanupDesktopIcons } from './services/desktop-icons.service'
import { getTrayEnabled, getAutostartEnabled, getAutostartMinimized, getAutostartPlaylistId, getKillLweOnQuit, getConfiguredBackupPath, getWeConfigPath } from './services/config.service'
import { refreshAutostartExec } from './services/autostart.service'
import { createTray } from './services/tray.service'
import { initPlaylistPlayer, playlistRestoreSkipScreens, restoreVolume, startPlaylist } from './services/playlist-player.service'
import { checkEarlierRunEngines, killAllLweProcesses } from './services/lwe-instances'
import { blockLaunches } from './services/lwe-launch'
import { getLweStatus } from './services/lwe-binary'
import { expandScreen, getDisplayTargets, initDisplay } from './services/display.service'
import { cancelRestore, restoreAssignedWallpapers } from './services/display-restore'
import { mergeSkipScreens } from './services/restore-plan'
import { initSchedule, takeCatchUp } from './services/schedule.service'
import { initAppRules } from './services/app-rules.service'
import { actionScreens } from './services/rule-actions.service'
import { initUpdates } from './services/update.service'
import { detectDesktopEnv, hasStatusNotifierHost } from './utils/platform'
import { needsSoftwareCompositing, readGpuVendors } from './utils/gpuWorkaround'
import { takeResetStores } from './utils/safeStore'
import { t } from './i18n'
import { getExtraLibraryRoots, getPreviewCachePath, getThumbnailsPath, getWorkshopPath } from './utils/paths'
import { isAppUrl, isSafeExternalUrl, isServablePreview } from './utils/urlPolicy'
import { rangeResponse } from './utils/rangeResponse'
import { attachAppearance, prepareAppearance, windowAppearanceOptions } from './services/appearance.service'
import appIcon from '../../resources/icon.png?asset'
import { getMainWindow, sendToRenderer, setMainWindow } from './utils/notifyWindow'

const startMinimized = process.argv.includes('--minimized')
holdLaunchIntent(parseLaunchIntent(process.argv, process.cwd()))
prepareAppearance()
if (needsSoftwareCompositing(detectDesktopEnv(), process.env.WAYLAND_DISPLAY, readGpuVendors())) {
  app.commandLine.appendSwitch('disable-gpu-compositing')
}

protocol.registerSchemesAsPrivileged([{ scheme: 'wallpaper', privileges: { supportFetchAPI: true, corsEnabled: true, stream: true } }])
let isQuitting = false
let hasKilledLweOnQuit = false

const gotInstanceLock = app.requestSingleInstanceLock()
if (!gotInstanceLock) app.quit()

async function applyFromEditor(folder: string): Promise<void> {
  try {
    await applyEditorWallpaper(folder)
    sendToRenderer(IpcChannels.EVENT_LIBRARY_CHANGED)
  } catch (err) {
    console.error('[Apply] Applying', folder, 'failed:', err)
    dialog.showErrorBox(t('dialog.applyFailedTitle'), t('dialog.applyFailed', { error: (err as Error).message }))
  }
}

app.on('second-instance', (_event, argv, workingDirectory) => {
  const win = getMainWindow()
  const intent = parseLaunchIntent(argv, workingDirectory)
  if (intent) runLaunchIntent(intent)
  if (intent?.kind === 'apply' || !win || (argv.includes('--minimized') && !intent)) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
})

// on a start the renderer pulls a publish folder or editor command itself (launch-intent handlers) once it is up
function runLaunchIntent(intent: LaunchIntent): void {
  if (intent.kind === 'apply') void applyFromEditor(intent.folder)
  else if (intent.kind === 'publish') sendToRenderer(IpcChannels.EVENT_OPEN_PUBLISH, intent.folder)
  else sendToRenderer(IpcChannels.EVENT_EDITOR_COMMAND, intent.command)
}

const BACKGROUND_SYNC_INTERVAL_MS = 3 * 60 * 1000
const TRAY_HOST_WAIT_MS = 10_000

// votes, dislikes and favorites made outside the app, and the failures of the ones made in it
function forwardSteamListEvents(): void {
  startUserListSync({
    onLikedChange: (ids) => { sendToRenderer(IpcChannels.EVENT_VOTED_IDS_CHANGED, ids) },
    onDislikedChange: (ids) => { sendToRenderer(IpcChannels.EVENT_DISLIKED_IDS_CHANGED, ids) },
    onFavoritesChange: (ids) => { sendToRenderer(IpcChannels.EVENT_FAVORITE_IDS_CHANGED, ids) }
  })
  onFailedVotesChange((failed) => { sendToRenderer(IpcChannels.EVENT_FAILED_VOTES_CHANGED, failed) })
  onFavoriteStatusChange((status) => { sendToRenderer(IpcChannels.EVENT_FAVORITE_STATUS_CHANGED, status) })
}

function libraryBackgroundSync() {
  const notifyLibraryChanged = (): void => { sendToRenderer(IpcChannels.EVENT_LIBRARY_CHANGED) }
  onHdrDetected(notifyLibraryChanged)
  onVideoDurationsChanged(notifyLibraryChanged)
  setVideoProbe(async (file) => {
    const info = await probeFile(file).catch(() => null)
    return info?.duration ? { duration: info.duration, codec: info.codec || undefined } : undefined
  })

  return {
    notifyLibraryChanged,
    syncResolutions: async (): Promise<void> => {
      if (await backfillResolutions()) notifyLibraryChanged()
    },
    syncOutdatedBackups: async (): Promise<void> => {
      try {
        if (await checkOutdatedBackups()) notifyLibraryChanged()
      } catch (err) {
        console.warn('[Backup] Outdated check failed:', err)
      }
    }
  }
}

// picks up votes/favorites made outside the app and items taken down from the Workshop
function startBackgroundSync(win: BrowserWindow): void {
  forwardSteamListEvents()
  const { notifyLibraryChanged, syncResolutions, syncOutdatedBackups } = libraryBackgroundSync()
  win.webContents.once('did-finish-load', () => {
    void syncResolutions()
    void syncOutdatedBackups()
    queueHdrCheck()
  })

  const pushSteamStatus = (): void => {
    sendToRenderer(IpcChannels.EVENT_STEAM_STATUS, isSteamRunning())
  }
  win.on('show', pushSteamStatus)
  win.on('restore', pushSteamStatus)

  setInterval(async () => {
    if (win.isDestroyed()) return
    const running = isSteamRunning()
    sendToRenderer(IpcChannels.EVENT_STEAM_STATUS, running)
    await syncOutdatedBackups()
    if (!running) return

    await checkSteamChanges().catch((err: unknown) => { console.warn('[WorkshopLock] Steam check failed:', err) })
    await retryUnfinished().catch((err: unknown) => { console.warn('[WorkshopLock] Retry failed:', err) })
    try {
      const { changed } = await checkUnavailableWallpapers()
      if (changed) notifyLibraryChanged()
      await syncResolutions()
    } catch { }
  }, BACKGROUND_SYNC_INTERVAL_MS)
}

// gives a panel that starts after us until the deadline, then shows the window
function showWindowUnlessTrayAppears(win: BrowserWindow): void {
  const deadline = Date.now() + TRAY_HOST_WAIT_MS
  const timer = setInterval(() => {
    if (win.isDestroyed() || win.isVisible() || hasStatusNotifierHost(0)) {
      clearInterval(timer)
    } else if (Date.now() >= deadline) {
      clearInterval(timer)
      win.show()
    }
  }, 1000)
}

function createWindow(): BrowserWindow {
  const startHidden = startMinimized && getTrayEnabled()
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    ...windowAppearanceOptions(),
    autoHideMenuBar: true,
    icon: appIcon,
    show: !startHidden,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  setMainWindow(win)
  attachAppearance(win)

  const devUrl = process.env.NODE_ENV === 'development' ? process.env['ELECTRON_RENDERER_URL'] : undefined
  const appUrl = devUrl ?? pathToFileURL(path.join(__dirname, '../renderer/index.html')).toString()

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  // The window only ever shows the app. A file dropped outside the drop targets, a link without a target or a
  // redirect would load that page with the whole electronAPI in it: links go to the browser, the rest is dropped
  const keepOnApp = (event: { url: string; preventDefault: () => void }, openLinks: boolean): void => {
    if (isAppUrl(event.url, appUrl)) return
    event.preventDefault()
    if (openLinks && isSafeExternalUrl(event.url)) void shell.openExternal(event.url)
  }
  // will-frame-navigate comes first, for the main frame as well, and will-navigate is skipped once that one prevents it
  win.webContents.on('will-frame-navigate', (event) => { keepOnApp(event, event.isMainFrame) })
  win.webContents.on('will-navigate', (event) => { keepOnApp(event, true) })
  win.webContents.on('will-redirect', (event) => { keepOnApp(event, false) })

  // closing hides to the tray, or quits without a StatusNotifier host
  win.on('close', (event) => {
    if (getTrayEnabled() && !isQuitting && hasStatusNotifierHost()) {
      event.preventDefault()
      win.hide()
    }
  })

  if (devUrl) {
    win.loadURL(devUrl).catch((err: unknown) => { console.error('[Main] loadURL failed:', err) })
  } else {
    win.loadFile(path.join(__dirname, '../renderer/index.html')).catch((err: unknown) => { console.error('[Main] loadFile failed:', err) })
  }

  if (startHidden && !hasStatusNotifierHost()) showWindowUnlessTrayAppears(win)

  return win
}

function announceResetStores(): void {
  const reset = takeResetStores()
  if (reset.length === 0) return
  void dialog.showMessageBox({
    type: 'warning',
    message: t('dialog.storeResetTitle'),
    detail: reset.map(({ file, keptAs }) => t('dialog.storeReset', { name: path.basename(file), keptAs })).join('\n\n')
  })
}

// only the clipboard may be asked for, nothing else the page could request
const allowedPermission = (permission: string): boolean => permission === 'clipboard-sanitized-write'

function restrictPermissions(): void {
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => { callback(allowedPermission(permission)) })
  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => allowedPermission(permission))
}

// wallpaper:// serves previews of files inside the known folders
function registerPreviewProtocol(): void {
  protocol.handle('wallpaper', async (request) => {
    let filePath: string
    try {
      filePath = decodeURIComponent(request.url.replace('wallpaper://', ''))
    } catch {
      return new Response(null, { status: 400 })
    }

    // previews only: pictures and videos inside the library, backup and thumbnail folders, not any file of the user
    const roots = [getWorkshopPath(), getConfiguredBackupPath(), ...getExtraLibraryRoots(), getThumbnailsPath(), getPreviewCachePath()]
    if (request.method !== 'GET' || !isServablePreview(filePath, roots.filter((root): root is string => !!root))) {
      return new Response(null, { status: 403 })
    }

    try {
      const range = request.headers.get('range')
      const partial = range ? await rangeResponse(filePath, range, { 'Access-Control-Allow-Origin': '*' }) : null
      if (partial) return partial
      const res = await net.fetch(pathToFileURL(filePath).toString())
      const headers = new Headers(res.headers)
      headers.set('Access-Control-Allow-Origin', '*')
      return new Response(res.body, { status: res.status, headers })
    } catch {
      // may still be downloading

      return new Response(null, { status: 404 })
    }
  })
}

function startAutostartPlaylist(resumed: boolean, targets: string[]): string[] {
  const playlistId = getAutostartPlaylistId()
  if (resumed || !playlistId || !getLweStatus().installed) return []
  try {
    startPlaylist(playlistId)
    return targets
  } catch (err) {
    console.error('[App] Failed to autostart playlist:', err)
    return []
  }
}

function restoreScreensOnStart(targets: string[], skipped: string[][]): void {
  const playlistScreens = playlistRestoreSkipScreens().flatMap((screen) => expandScreen(screen, targets))
  const skip = mergeSkipScreens(playlistScreens, ...skipped)
  void restoreAssignedWallpapers(skip, restoreVolume)
    .catch((err: unknown) => { console.error('[Display] Restore failed:', err) })
    .finally(() => {
      const apply = takeLaunchIntent('apply')
      if (apply) void applyFromEditor(apply.folder)
    })
}

app.whenReady().then(async () => {
  if (!gotInstanceLock) return
  restrictPermissions()
  registerPreviewProtocol()

  const copyRoots = [getConfiguredBackupPath(), ...getExtraLibraryRoots()].filter((root): root is string => !!root)
  await recoverInterruptedCopiesIn(copyRoots)
  initLibrary()
  rememberPlaylistFolders(getWeConfigPath())
  // the wallpaper editor runs our video optimizer; it finds it in the data folder, not in an AppImage's changing mount
  installVideoCli(app.isPackaged ? path.join(process.resourcesPath, VIDEO_CLI_NAME) : path.join(app.getAppPath(), 'out', 'cli', VIDEO_CLI_NAME))

  const win = createWindow()
  announceResetStores()
  bindSteamToWindow(win)
  registerAllHandlers(win)
  void initWorkshopLock().catch((err: unknown) => { console.error('[WorkshopLock] Start failed:', err) })
  startWatcher()
  startBackgroundSync(win)
  await checkEarlierRunEngines()
  initDesktopIcons()
  initDisplay()
  const resumed = initPlaylistPlayer()
  const targets = getDisplayTargets()

  if (getTrayEnabled()) createTray()

  if (getAutostartEnabled()) refreshAutostartExec(getAutostartMinimized())

  const autostartScreens = startAutostartPlaylist(resumed, targets)
  const catchUp = takeCatchUp()
  const scheduleScreens = catchUp.flatMap((rule) => actionScreens(rule.action, rule.screen, targets))
  initSchedule(catchUp)
  initAppRules()
  initUpdates()

  restoreScreensOnStart(targets, [autostartScreens, scheduleScreens])
}).catch((err: unknown) => { console.error('[Main] startup failed:', err) })

app.on('before-quit', (event) => {
  isQuitting = true
  cancelRestore()
  blockLaunches()

  if (getKillLweOnQuit() && !hasKilledLweOnQuit) {
    event.preventDefault()
    hasKilledLweOnQuit = true
    killAllLweProcesses().catch((err: unknown) => { console.error('[Main] killing engines on quit failed:', err) }).finally(() => { app.quit() })
  }
})

app.on('will-quit', () => {
  flushDurationCache()
  cleanupDesktopIcons()
})

app.on('window-all-closed', () => {
  cleanupDesktopIcons()
  if (process.platform !== 'darwin') app.quit()
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow()
  } else {
    BrowserWindow.getAllWindows()[0].show()
  }
})
