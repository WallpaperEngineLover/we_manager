import { deleteOwnUpload, editOwnUpload, listOwnUploads } from '../services/workshop-uploads.service'
import { BrowserWindow, ipcMain } from 'electron'
import { IpcChannels } from '@shared/ipc-channels'
import { queryWorkshop, getWorkshopItem, queryWorkshopByCreator } from '../services/workshop.service'
import { t } from '../i18n'
import { notifyContents } from '../utils/notifyWindow'
import { pickOne } from '../utils/dialogs'
import { withIpcErrorCode } from '@shared/ipcError'
import { inspectFolderForPublish, publishWallpaperFolder } from '../services/workshop-publish.service'
import type { PublishRequest } from '@shared/workshop-publish'
import type { WorkshopQueryParams, CreatorWorkshopQueryParams } from '@shared/types'

async function withErrorCode<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call()
  } catch (err) {
    throw withIpcErrorCode(err)
  }
}

export function registerWorkshopHandlers(): void {
  ipcMain.handle(IpcChannels.WORKSHOP_QUERY, async (_e, params: WorkshopQueryParams) => {
    return withErrorCode(() => queryWorkshop(params))
  })

  ipcMain.handle(IpcChannels.WORKSHOP_GET_ITEM, async (_e, publishedFileId: string) => {
    return withErrorCode(() => getWorkshopItem(publishedFileId))
  })

  ipcMain.handle(
    IpcChannels.WORKSHOP_QUERY_BY_CREATOR,
    async (_e, creatorSteamId: string, params?: CreatorWorkshopQueryParams) => {
      return withErrorCode(() => queryWorkshopByCreator(creatorSteamId, params))
    }
  )

  ipcMain.handle(IpcChannels.WORKSHOP_PUBLISH_PICK, async () => {
    return pickOne({ properties: ['openDirectory'], title: t('dialog.pickPublishFolder') })
  })

  ipcMain.handle(IpcChannels.WORKSHOP_UPLOADS_LIST, () => listOwnUploads())
  ipcMain.handle(IpcChannels.WORKSHOP_UPLOADS_DELETE, (_e, id: string) => deleteOwnUpload(String(id)))
  ipcMain.handle(IpcChannels.WORKSHOP_UPLOADS_EDIT, (e, id: string) =>
    editOwnUpload(BrowserWindow.fromWebContents(e.sender), String(id))
  )

  ipcMain.handle(IpcChannels.WORKSHOP_PUBLISH_INSPECT, (_e, folder: string) => inspectFolderForPublish(folder))

  ipcMain.handle(IpcChannels.WORKSHOP_PUBLISH_START, (e, request: PublishRequest) =>
    publishWallpaperFolder(request, (progress) => notifyContents(e.sender, IpcChannels.EVENT_WORKSHOP_PUBLISH_PROGRESS, progress))
  )
}
