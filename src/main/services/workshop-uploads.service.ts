import { promises as fsp } from 'fs'
import * as path from 'path'
import { setTimeout as sleep } from 'timers/promises'
import type { BrowserWindow } from 'electron'
import { t } from '../i18n'
import type { EditUploadResult } from '@shared/editorCommand'
import type { WorkshopItem } from '@shared/types'
import { deleteWorkshopItemRaw, getLocalAccountId, workshopCall } from './steam.service'
import { queryPublishedBy } from './workshop.service'
import { deleteUpload, editUpload, listUploads, type DeleteResult, type UploadsDeps } from './workshop-uploads'
import { launchEditor } from './editor.service'
import { subscribeAndDownload } from './steam-download'
import * as library from './library.service'

const deps: UploadsDeps = {
  accountId: getLocalAccountId,
  published: queryPublishedBy,
  deleteRaw: deleteWorkshopItemRaw,
  exists: async (id) => {
    try {
      return !!(await workshopCall<unknown>('getItem', BigInt(id), {}))
    } catch (err) {
      // an id Steam can no longer resolve throws, a broken connection does not mean the item is gone
      if (/not running|timed out|host exited|window is open|not initialized/i.test((err as Error).message)) throw err
      return false
    }
  },
  sleep,
  text: t
}

let deleting = false

export function listOwnUploads(): Promise<WorkshopItem[]> {
  return listUploads(deps)
}

export async function deleteOwnUpload(id: string): Promise<DeleteResult> {
  if (deleting) return { ok: false, error: t('uploads.busy') }
  deleting = true
  try {
    return await deleteUpload(id, deps)
  } catch (err) {
    return { ok: false, error: (err as Error).message }
  } finally {
    deleting = false
  }
}

async function folderWithProject(id: string): Promise<string | null> {
  const folder = library.getWallpaper(id)?.localPath
  if (!folder) return null
  return fsp.access(path.join(folder, 'project.json')).then(() => folder, () => null)
}

export async function editOwnUpload(win: BrowserWindow | null, id: string): Promise<EditUploadResult> {
  try {
    return await editUpload(id, {
      ownIds: async () => (await listOwnUploads()).map((item) => item.publishedFileId),
      localFolder: folderWithProject,
      download: (itemId) => {
        if (!win) throw new Error(t('uploads.noWindow'))
        return subscribeAndDownload(win, itemId)
      },
      launch: (folder, itemId) => launchEditor([folder, '--update-item', itemId]),
      text: t
    })
  } catch (err) {
    return { ok: false, status: 'failed', error: (err as Error).message }
  }
}
