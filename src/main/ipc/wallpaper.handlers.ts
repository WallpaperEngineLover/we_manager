import { BrowserWindow, dialog, ipcMain } from 'electron'
import { IpcChannels } from '@shared/ipc-channels'
import { detectEnvironment } from '../services/wallpaper.service'
import { getWallpaper, updateWallpaper } from '../services/library.service'
import { getActiveWallpaperId } from '../services/wallpaper-state.service'
import { releasePlaylistScreen } from '../services/playlist-player.service'
import {
  expandScreen,
  getDisplayTargets,
  getScreenAssignments,
  isShownOn,
  showSpan,
  showSplitScreen,
  showWallpaper,
  stopDisplay,
  testFreshLaunch
} from '../services/display.service'
import type { ApplyWallpaperOptions, ScreenTarget, SplitScreen } from '@shared/types'
import { setSplitScreen } from '../services/config.service'
import { deleteThumbnail, generateThumbnail, IMAGE_EXTENSIONS, useThumbnailFile } from '../services/thumbnail.service'
import { t } from '../i18n'

export function registerWallpaperHandlers(): void {
  ipcMain.handle(IpcChannels.WALLPAPER_DETECT_ENV, () => {
    return detectEnvironment()
  })

  ipcMain.handle(IpcChannels.WALLPAPER_GET_ACTIVE, () => {
    const id = getActiveWallpaperId()
    return id ? getWallpaper(id) : null
  })

  ipcMain.handle(IpcChannels.WALLPAPER_GET_ASSIGNMENTS, () => getScreenAssignments())

  ipcMain.handle(IpcChannels.WALLPAPER_GET_TARGETS, () => getDisplayTargets())

  ipcMain.handle(IpcChannels.WALLPAPER_APPLY, async (_e, options: ApplyWallpaperOptions) => {
    const wallpaper = getWallpaper(options.wallpaperId)
    if (!wallpaper) throw new Error(`Wallpaper ${options.wallpaperId} not found in library`)

    // a playlist would replace it again on its next switch
    for (const target of expandScreen(options.screen)) releasePlaylistScreen(target)

    const appliedPath = await showWallpaper(wallpaper, options.screen, { backend: options.backend })

    if (isShownOn(options.wallpaperId, options.screen)) {
      updateWallpaper(options.wallpaperId, {
        appliedCount: (wallpaper.appliedCount ?? 0) + 1,
        lastAppliedAt: Date.now()
      })
    }

    return { ok: true, appliedPath }
  })

  ipcMain.handle(IpcChannels.WALLPAPER_STOP, async (_e, screen?: ScreenTarget) => {
    for (const s of expandScreen(screen)) releasePlaylistScreen(s)
    await stopDisplay(screen)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.WALLPAPER_SET_SPLIT, (_e, screen: ScreenTarget, split: SplitScreen | null) => {
    setSplitScreen(screen, split)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.WALLPAPER_SHOW_SPLIT, async (_e, screen: ScreenTarget) => {
    await showSplitScreen(screen, () => releasePlaylistScreen(screen))
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.WALLPAPER_SHOW_SPAN, async (_e, wallpaperId: string, screens: ScreenTarget[]) => {
    const wallpaper = getWallpaper(wallpaperId)
    if (!wallpaper) throw new Error(`Wallpaper ${wallpaperId} not found in library`)
    const shown = await showSpan(wallpaper, screens, { beforeLaunch: (group) => { for (const s of group) releasePlaylistScreen(s) } })
    if (!shown) return { ok: false }
    updateWallpaper(wallpaperId, { appliedCount: (wallpaper.appliedCount ?? 0) + 1, lastAppliedAt: Date.now() })
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.WALLPAPER_TEST_LAUNCH, async (_e, wallpaperId: string, screen?: ScreenTarget) => {
    for (const s of expandScreen(screen).slice(0, 1)) releasePlaylistScreen(s)
    await testFreshLaunch(wallpaperId, screen)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.WALLPAPER_GENERATE_THUMBNAIL, (_e, wallpaperId: string) => generateThumbnail(wallpaperId))

  ipcMain.handle(IpcChannels.WALLPAPER_PICK_THUMBNAIL, async (_e, wallpaperId: string) => {
    const win = BrowserWindow.getFocusedWindow()
    const options = {
      properties: ['openFile' as const],
      title: t('dialog.pickThumbnail'),
      filters: [{ name: t('dialog.images'), extensions: IMAGE_EXTENSIONS.map((e) => e.slice(1)) }]
    }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    return useThumbnailFile(wallpaperId, result.filePaths[0])
  })

  ipcMain.handle(IpcChannels.WALLPAPER_DELETE_THUMBNAIL, (_e, wallpaperId: string) => deleteThumbnail(wallpaperId))
}
