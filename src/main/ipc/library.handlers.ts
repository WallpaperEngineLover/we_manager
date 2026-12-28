import { ipcMain, BrowserWindow } from 'electron'
import { IpcChannels } from '@shared/ipc-channels'
import * as library from '../services/library.service'
import { checkOutdatedBackups } from '../services/backup.service'
import { pushToEngines } from '../services/display.service'
import { restoreRepairStashes } from '../services/workshop-verify.service'
import { deleteLocalWallpapers, transferWallpapers, type TransferMode } from '../services/library-transfer.service'
import { editOwnTags } from '../services/own-tags.service'
import type { OwnTagsPatch } from '@shared/ownWallpaper'
import type { LibraryFilters, WallpaperMeta } from '@shared/types'

export function registerLibraryHandlers(win: BrowserWindow): void {
  ipcMain.handle(IpcChannels.LIBRARY_TRANSFER, (_e, ids: string[], libraryPath: string, mode: TransferMode) => {
    return transferWallpapers(ids, libraryPath, mode, win)
  })

  ipcMain.handle(IpcChannels.LIBRARY_DELETE_LOCAL, (_e, ids: string[]) => deleteLocalWallpapers(ids))

  ipcMain.handle(IpcChannels.LIBRARY_EDIT_OWN_TAGS, (_e, ids: string[], patch: OwnTagsPatch) => editOwnTags(ids, patch))

  ipcMain.handle(IpcChannels.LIBRARY_GET_ALL, (_e, filters?: LibraryFilters) => {
    return library.getAllWallpapers(filters)
  })

  ipcMain.handle(IpcChannels.LIBRARY_PROBE_DURATIONS, (_e, ids: string[]) => {
    const shown = ids.map((id) => library.getWallpaper(id)).filter((w): w is WallpaperMeta => !!w)
    library.probeMissingDurations(shown)
  })

  ipcMain.handle(IpcChannels.LIBRARY_GET_ONE, (_e, id: string) => {
    return library.getWallpaper(id)
  })

  ipcMain.handle(IpcChannels.LIBRARY_UPDATE, (_e, id: string, patch: Partial<WallpaperMeta>) => {
    library.updateWallpaper(id, patch)
    return library.getWallpaper(id)
  })

  ipcMain.handle(IpcChannels.LIBRARY_SCAN, async () => {
    await restoreRepairStashes()
    const result = await library.scanLibrary()
    await checkOutdatedBackups()
    return result
  })

  ipcMain.handle(IpcChannels.LIBRARY_DISTINCT_TAGS, () => {
    return library.getDistinctTags()
  })

  ipcMain.handle(IpcChannels.LIBRARY_RESET_FPS_OVERRIDES, async () => {
    const result = library.resetAllFpsOverrides()
    await pushToEngines({ fps: true })
    return result
  })

  ipcMain.handle(IpcChannels.LIBRARY_CHECK_UNAVAILABLE, () => {
    return library.checkUnavailableWallpapers(true)
  })
}
