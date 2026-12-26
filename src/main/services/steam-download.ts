import * as path from 'path'
import { setTimeout as sleep } from 'timers/promises'
import type { BrowserWindow } from 'electron'
import { IpcChannels } from '@shared/ipc-channels'
import * as steam from './steam.service'
import * as library from './library.service'
import * as workshopLock from './workshop-lock.service'
import { cancelPendingRemoval } from './steam-unsubscribe'
import { exists } from '../utils/fsutil'
import { isWorkshopLocked } from '../utils/workshopLockState'
import { notifyWindow } from '../utils/notifyWindow'

const POLLS_PER_TICK = 6
const STALLED_AFTER_MS = 2 * 60 * 1000

interface Poll {
  state: number
  percentage: number
  bytes: number
  movedAt: number
}

const polls = new Set<Poll>()

// a pending download (item taken down, Steam paused) never ends: it counts as work only while its state or bytes move
export function downloadsRunning(): boolean {
  const now = Date.now()
  return [...polls].some((poll) => now - poll.movedAt < STALLED_AFTER_MS)
}

// by item state, GetItemDownloadInfo can still answer for a finished item
async function downloadFinished(win: BrowserWindow, itemId: string, seen: Poll): Promise<boolean> {
  const id = BigInt(itemId)
  const [state, info] = await Promise.all([
    steam.fetchItemState(id).catch(() => null),
    steam.getDownloadInfo(id)
  ])
  if (state === null) return false
  if (state !== seen.state) {
    console.log(
      `[Steam] ${itemId}: item state ${state}` +
        (info ? `, ${info.bytesDownloaded}/${info.bytesTotal} bytes` : ', no download info')
    )
    seen.state = state
    seen.movedAt = Date.now()
  }
  const busy = (state & (steam.ITEM_STATE_DOWNLOADING | steam.ITEM_STATE_DOWNLOAD_PENDING)) !== 0
  const installed = (state & steam.ITEM_STATE_INSTALLED) !== 0 && (state & steam.ITEM_STATE_NEEDS_UPDATE) === 0 && !busy
  if (installed || (!busy && !info)) return true

  // the watcher may have imported the half-written folder
  const entry = library.getWallpaper(itemId)
  if (entry?.source === 'workshop' && !entry.downloading) library.updateWallpaper(itemId, { downloading: true })
  // sent for the bytes too: one percent of a big item can take longer than the window waits for a sign of life
  if (info && (info.bytesDownloaded !== seen.bytes || info.percentage !== seen.percentage)) {
    seen.bytes = info.bytesDownloaded
    seen.percentage = info.percentage
    seen.movedAt = Date.now()
    notifyWindow(win, IpcChannels.EVENT_DOWNLOAD_PROGRESS, info)
  }
  return false
}

async function importDownloaded(itemId: string): Promise<boolean> {
  const meta = await library.importWallpaperById(itemId).catch((err: unknown) => {
    console.error(`[Steam] Import of ${itemId} failed:`, err)
    return null
  })
  return !!meta && !meta.downloading && !meta.downloadFailed && !!meta.localPath && !!library.readProjectJson(meta.localPath)
}

export function startDownloadPoll(win: BrowserWindow, itemId: string, intervalMs = 1000): Promise<boolean> {
  const seen: Poll = { state: -1, percentage: -1, bytes: -1, movedAt: Date.now() }
  let polling = false
  let tick = 0
  polls.add(seen)

  return new Promise((resolve) => {
    const timer = setInterval(async () => {
      const stop = (): void => {
        clearInterval(timer)
        polls.delete(seen)
      }
      if (win.isDestroyed()) {
        stop()
        resolve(false)
        return
      }
      if (tick++ % Math.ceil(polls.size / POLLS_PER_TICK) !== 0) return
      if (polling || !steam.isSteamAllowed()) return
      polling = true
      let finished = false
      try {
        finished = await downloadFinished(win, itemId, seen)
      } finally {
        polling = false
      }
      if (!finished) return

      stop()
      importDownloaded(itemId)
        .then((success) => {
          resolve(success)
          notifyWindow(win, IpcChannels.EVENT_DOWNLOAD_PROGRESS, {
            itemId,
            bytesDownloaded: 0,
            bytesTotal: 0,
            percentage: success ? 100 : 0,
            status: success ? 'completed' : 'error'
          })
        })
        .catch((err: unknown) => { console.error(`[Steam] Finishing import of ${itemId} failed:`, err) })
    }, intervalMs)
  })
}

 type SubscribeOutcome = 'started' | 'locked' | 'installed'

export async function subscribeAndDownload(win: BrowserWindow, itemId: string): Promise<SubscribeOutcome> {
  cancelPendingRemoval(itemId)
  await steam.subscribeToItem(BigInt(itemId))
  if (isWorkshopLocked()) {
    const entry = library.getWallpaper(itemId)
    if (entry?.source === 'workshop' && !entry.subscribed) library.updateWallpaper(itemId, { subscribed: true })
    if (entry?.source === 'workshop' && entry.localPath && (await exists(path.join(entry.localPath, 'project.json')))) {
      workshopLock.dropBlocked('unsubscribe', itemId)
      return 'installed'
    }
    workshopLock.reportBlocked('subscribe', itemId)
    return 'locked'
  }
  await startDownload(win, itemId)
  return 'started'
}

// subscribing doesn't always start the download
export async function startDownload(win: BrowserWindow, itemId: string): Promise<void> {
  await steam.downloadItem(BigInt(itemId))
  void startDownloadPoll(win, itemId)
}

// DownloadItem may do nothing for an item Steam counts as installed; dir is null when the old folder is still there
export async function downloadStarts(itemId: bigint, dir: string | null, timeoutMs: number): Promise<boolean> {
  const until = Date.now() + timeoutMs
  while (Date.now() < until) {
    if ((await steam.isItemDownloading(itemId)) || (dir && (await exists(dir)))) return true
    await sleep(1000)
  }
  return false
}
