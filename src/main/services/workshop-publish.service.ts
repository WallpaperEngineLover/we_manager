import { WE_APP_ID } from '@shared/constants'
import { getSteamIdentity } from './config.service'
import { t } from '../i18n'
import { stageOfStatus, type PublishProgress, type PublishRequest as Request, type PublishResult as Result } from '@shared/workshop-publish'
import { getLocalAccountId, steamCallWithProgress, workshopCall } from './steam.service'
import { probeFile } from './video-tools.service'
import {
  inspectPublishFolder,
  publishFolder,
  type PublishDeps,
  type PublishInspection
} from './workshop-publish'

interface UgcResult {
  itemId: bigint
  needsToAcceptAgreement: boolean
}

const deps: PublishDeps = {
  uploader: {
    createItem: () => workshopCall<UgcResult>('createItem', WE_APP_ID),
    updateItem: (itemId, onProgress, details) =>
      steamCallWithProgress<UgcResult>('uploadItem', [itemId, details, WE_APP_ID], (raw) => {
        const value = raw as { status?: number; progress?: number | bigint; total?: number | bigint }
        onProgress({ stage: stageOfStatus(Number(value.status ?? 0)), done: Number(value.progress ?? 0), total: Number(value.total ?? 0) })
      })
  },
  itemOwner: async (itemId) => {
    let item: { owner?: { accountId?: number } } | null
    try {
      item = await workshopCall<{ owner?: { accountId?: number } } | null>('getItem', itemId, {})
    } catch (err) {
      // Steam refuses an id it no longer knows, a broken connection looks different
      return /not found|no match|unavailable|invalid/i.test((err as Error).message) ? 'gone' : null
    }
    if (!item) return 'gone'
    if (typeof item.owner?.accountId !== 'number') return null
    return item.owner.accountId === (await getLocalAccountId()) ? 'own' : 'other'
  },
  probeVideo: async (file) => {
    const info = await probeFile(file)
    return info.width > 0 && info.height > 0 ? { width: info.width, height: info.height } : null
  },
  text: t
}

let publishing = false

export function inspectFolderForPublish(folder: string): Promise<PublishInspection> {
  return inspectPublishFolder(folder, deps)
}

export async function publishWallpaperFolder(request: Request, onProgress: (progress: PublishProgress) => void): Promise<Result> {
  // the item is made for Wallpaper Engine, which only works while Steam runs as that app (not the stand-in identity of users without it)
  if (getSteamIdentity() !== 'wallpaper-engine') return { ok: false, error: t('publish.needsWe') }
  // two uploads at once would both create an item
  if (publishing) return { ok: false, error: t('publish.busy') }
  publishing = true
  try {
    return await publishFolder(request, deps, onProgress)
  } catch (err) {
    return { ok: false, error: (err as Error).message }
  } finally {
    publishing = false
  }
}
