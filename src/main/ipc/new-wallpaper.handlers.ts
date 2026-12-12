import { ipcMain } from 'electron'
import { IpcChannels } from '@shared/ipc-channels'
import { withoutDot } from '@shared/constants'
import { NEW_PREVIEW_EXTENSIONS, NEW_SOURCE_EXTENSIONS, type NewWallpaperRequest } from '@shared/newWallpaper'
import { capturePreview, choosePreview, createWallpaper, discardDraft, draftWallpaper } from '../services/new-wallpaper.service'
import { pickFiles } from '../utils/dialogs'
import { pickThumbnail } from './pickThumbnail'
import { t } from '../i18n'

export function registerNewWallpaperHandlers(): void {
  ipcMain.handle(IpcChannels.NEW_WALLPAPER_PICK, () =>
    pickFiles({
      properties: ['openFile', 'multiSelections'],
      title: t('create.pickTitle'),
      filters: [{ name: t('create.pickFilter'), extensions: withoutDot(NEW_SOURCE_EXTENSIONS) }]
    })
  )
  ipcMain.handle(IpcChannels.NEW_WALLPAPER_DRAFT, (_e, source: string) => draftWallpaper(String(source)))
  ipcMain.handle(IpcChannels.NEW_WALLPAPER_CAPTURE, (_e, token: string) => capturePreview(token))
  ipcMain.handle(IpcChannels.NEW_WALLPAPER_PREVIEW, async (_e, token: string, picture?: string) => {
    const chosen = picture || (await pickThumbnail(NEW_PREVIEW_EXTENSIONS))
    return chosen ? choosePreview(token, chosen) : null
  })
  ipcMain.handle(IpcChannels.NEW_WALLPAPER_CREATE, (_e, request: NewWallpaperRequest) => createWallpaper(request))
  ipcMain.handle(IpcChannels.NEW_WALLPAPER_DISCARD, (_e, token: string) => { discardDraft(token) })
}
