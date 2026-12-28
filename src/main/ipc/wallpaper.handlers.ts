import { ipcMain } from 'electron'
import { IpcChannels } from '@shared/ipc-channels'
import { countApplied, getWallpaper } from '../services/library.service'
import { releasePlaylistScreen } from '../services/playlist-player.service'
import {
  expandScreen,
  getDisplayTargets,
  getScreenAssignments,
  showSpan,
  showSplitScreen,
  showWallpaper,
  testFreshLaunch
} from '../services/display.service'
import type { ApplyWallpaperOptions, ScreenTarget, SplitScreen, WallpaperMeta } from '@shared/types'
import { refreshWallpaper } from '../services/wallpaper-refresh.service'
import { setSplitScreen } from '../services/config.service'
import { deleteThumbnail, generateThumbnail, useThumbnailFile } from '../services/thumbnail.service'
import { pickThumbnail } from './pickThumbnail'

function requireWallpaper(id: string): WallpaperMeta {
  const wallpaper = getWallpaper(id)
  if (!wallpaper) throw new Error(`Wallpaper ${id} not found in library`)
  return wallpaper
}

const releasePlaylistScreens = (screens: ScreenTarget[]): void => { for (const screen of screens) releasePlaylistScreen(screen) }

export function registerWallpaperHandlers(): void {
  ipcMain.handle(IpcChannels.WALLPAPER_GET_ASSIGNMENTS, () => getScreenAssignments())

  ipcMain.handle(IpcChannels.WALLPAPER_GET_TARGETS, () => getDisplayTargets())

  ipcMain.handle(IpcChannels.WALLPAPER_APPLY, async (_e, options: ApplyWallpaperOptions) => {
    const wallpaper = requireWallpaper(options.wallpaperId)

    // a playlist would replace it again on its next switch
    const shown = await showWallpaper(wallpaper, options.screen, { beforeLaunch: releasePlaylistScreens })
    if (shown) countApplied(wallpaper.id)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.WALLPAPER_REFRESH, (_e, id: string, patch: Partial<WallpaperMeta>) => refreshWallpaper(id, patch))

  ipcMain.handle(IpcChannels.WALLPAPER_SET_SPLIT, (_e, screen: ScreenTarget, split: SplitScreen | null) => {
    setSplitScreen(screen, split)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.WALLPAPER_SHOW_SPLIT, async (_e, screen: ScreenTarget) => {
    await showSplitScreen(screen, () => releasePlaylistScreen(screen))
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.WALLPAPER_SHOW_SPAN, async (_e, wallpaperId: string, screens: ScreenTarget[]) => {
    const wallpaper = requireWallpaper(wallpaperId)
    const shown = await showSpan(wallpaper, screens, { beforeLaunch: releasePlaylistScreens })
    if (!shown) return { ok: false }
    countApplied(wallpaper.id)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.WALLPAPER_TEST_LAUNCH, async (_e, wallpaperId: string, screen?: ScreenTarget) => {
    for (const s of expandScreen(screen).slice(0, 1)) releasePlaylistScreen(s)
    await testFreshLaunch(wallpaperId, screen)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.WALLPAPER_GENERATE_THUMBNAIL, (_e, wallpaperId: string) => generateThumbnail(wallpaperId))

  ipcMain.handle(IpcChannels.WALLPAPER_PICK_THUMBNAIL, async (_e, wallpaperId: string) => {
    const picked = await pickThumbnail()
    return picked ? useThumbnailFile(wallpaperId, picked) : null
  })

  ipcMain.handle(IpcChannels.WALLPAPER_DELETE_THUMBNAIL, (_e, wallpaperId: string) => deleteThumbnail(wallpaperId))
}
