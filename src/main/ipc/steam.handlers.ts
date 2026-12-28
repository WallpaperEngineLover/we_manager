import { ipcMain, shell, BrowserWindow } from 'electron'
import { IpcChannels } from '@shared/ipc-channels'
import * as steam from '../services/steam.service'
import * as library from '../services/library.service'
import { forEachLimit } from '../utils/concurrency'
import * as verify from '../services/workshop-verify.service'
import { getSteamBlocked, getSteamIdentity } from '../services/config.service'
import { WorkshopLockedError } from '../utils/workshopLockState'
import * as workshopLock from '../services/workshop-lock.service'
import type { SubscribedList } from '../services/workshop-lock.service'
import { t } from '../i18n'
import { setDependencyInstaller } from '../services/dependency.service'
import { downloadsRunning, startDownload, stopDownloadPolls, subscribeAndDownload } from '../services/steam-download'
import { notifyWindow } from '../utils/notifyWindow'
import { workshopPageUrl } from '../utils/urlPolicy'
import { repairItem, repairing } from '../services/steam-repair'
import { finishUnsubscribe } from '../services/steam-unsubscribe'
import { isWallpaperEngineItem } from '../services/workshop.service'
import { copyWallpaperFolder } from '../services/backup.service'

// every item reports, which re-rendered the whole library thousands of times a second
const VERIFY_PROGRESS_INTERVAL_MS = 150

// an item the app unsubscribed from while the folder was locked: finish it once Steam agrees
async function resumeUnsubscribe(itemId: string, subscribedItems: SubscribedList, lastTry?: boolean): Promise<boolean> {
  const wallpaper = library.getWallpaper(itemId)
  if (wallpaper?.source !== 'workshop' || wallpaper.subscribed) return wallpaper?.source === 'backup'
  // as Spacewar the list is not Wallpaper Engine's, which proves nothing about this item
  if (getSteamIdentity() !== 'wallpaper-engine') return false

  const subscribed = await subscribedItems().catch(() => [] as string[])
  let stillSubscribed = subscribed.includes(itemId)
  if (subscribed.length === 0) {
    const itemState = await steam.fetchItemState(BigInt(itemId))
    if ((itemState & (steam.ITEM_STATE_INSTALLED | steam.ITEM_STATE_SUBSCRIBED)) === 0 && !lastTry) {
      throw new Error(`Steam does not know item ${itemId} yet`)
    }
    stillSubscribed = (itemState & steam.ITEM_STATE_SUBSCRIBED) !== 0
  }
  if (stillSubscribed) library.updateWallpaper(itemId, { subscribed: true })
  else {
    // a backup may have finished during the questions to Steam
    const current = library.getWallpaper(itemId)
    if (current?.source !== 'workshop' || current.subscribed) return current?.source === 'backup'
    await finishUnsubscribe(itemId, current)
  }
  return false
}

function registerLockHandlers(win: BrowserWindow): void {
  setDependencyInstaller(async (itemId) => {
    if (!(await isWallpaperEngineItem(itemId))) throw new Error(t('dependency.notWallpaper', { id: itemId }))
    const outcome = await subscribeAndDownload(win, itemId)
    if (outcome === 'locked') throw new WorkshopLockedError(t('workshopLock.blocked'))
    return outcome === 'installed'
  }, async (itemId, from, to) => {
    await copyWallpaperFolder(itemId, from, to, win, 'copy')
  })
  workshopLock.setResumeHandlers({
    subscribe: async (itemId, subscribedItems) => {
      // DownloadItem also fetches items that are not subscribed, an empty list is Steam not having synced yet
      const subscribed = await subscribedItems().catch(() => [] as string[])
      if (subscribed.length > 0 && !subscribed.includes(itemId)) return
      await startDownload(win, itemId)
    },
    unsubscribe: resumeUnsubscribe,
    rescan: () => library.scanLibrary(),
    itemWorkRunning: () => repairing.size > 0 || (downloadsRunning() && steam.isSteamRunning())
  })
}

function registerSubscriptionHandlers(win: BrowserWindow): void {
  ipcMain.handle(IpcChannels.STEAM_SUBSCRIBE, async (_e, itemId: string) => {
    const outcome = await subscribeAndDownload(win, itemId)
    return { ok: true, locked: outcome === 'locked', installed: outcome === 'installed' }
  })

  ipcMain.handle(IpcChannels.STEAM_UNSUBSCRIBE, async (_e, itemId: string) => {
    await steam.unsubscribeFromItem(BigInt(itemId))
    stopDownloadPolls(itemId)
    // read after the wait for its turn, a backup may have finished meanwhile
    const wallpaper = library.getWallpaper(itemId)
    workshopLock.dropBlocked('subscribe', itemId)
    const noLongerSubscribed = { subscribed: false, downloading: false, downloadFailed: false }
    // a backup entry's localPath is the backup itself
    if (wallpaper && wallpaper.source !== 'workshop') {
      library.updateWallpaper(itemId, noLongerSubscribed)
      return { ok: true }
    }
    try {
      await finishUnsubscribe(itemId, wallpaper)
    } catch (err) {
      if (!(err instanceof WorkshopLockedError)) throw err
      library.updateWallpaper(itemId, noLongerSubscribed)
      workshopLock.reportBlocked('unsubscribe', itemId)
    }
    return { ok: true }
  })
}

function registerRepairHandlers(win: BrowserWindow): void {
  ipcMain.handle(IpcChannels.STEAM_REDOWNLOAD, async (_e, itemId: string) => {
    if (!(await repairItem(win, itemId))) throw new Error(`Steam did not start downloading ${itemId} again`)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.STEAM_VERIFY, (_e, itemIds?: string[]) => {
    let lastSent = 0
    return verify.verifyItems(itemIds, (done, total) => {
      const now = Date.now()
      if (done > 0 && done < total && now - lastSent < VERIFY_PROGRESS_INTERVAL_MS) return
      lastSent = now
      notifyWindow(win, IpcChannels.EVENT_VERIFY_PROGRESS, { done, total })
    })
  })

  ipcMain.handle(IpcChannels.STEAM_REPAIR, async (_e, itemIds: string[]) => {
    let started = 0
    let failed = 0
    let finished = 0
    let total = itemIds.length
    const sendProgress = (): void => notifyWindow(win, IpcChannels.EVENT_REPAIR_PROGRESS, { done: finished, total })
    await forEachLimit(itemIds, 3, async (id) => {
      try {
        const repair = await repairItem(win, id)
        if (repair) {
          started++
          void repair.done.finally(() => {
            finished++
            sendProgress()
          })
          return
        }
      } catch (err) {
        console.error(`[Steam] Repair of ${id} failed:`, err)
      }
      failed++
      total--
      sendProgress()
    })
    return { started, failed }
  })
}

function registerVoteHandlers(): void {
  ipcMain.handle(IpcChannels.STEAM_VOTE, async (_e, itemId: string, voteUp: boolean) => {
    await steam.voteOnItemAndConfirm(BigInt(itemId), voteUp)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.STEAM_FAVORITE, async (_e, itemId: string, add: boolean) => {
    await steam.setFavorite(BigInt(itemId), add)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.STEAM_OPEN_WORKSHOP, async (_e, itemId: string) => {
    const id = BigInt(itemId)
    // the overlay belongs to the client, while that is blocked the page opens in the browser
    if (getSteamBlocked()) await shell.openExternal(workshopPageUrl(id))
    else await steam.openWorkshopItemOverlay(id)
    return { ok: true }
  })
}

function registerLookupHandlers(): void {
  ipcMain.handle(IpcChannels.STEAM_IS_RUNNING, () => steam.isSteamRunning())
  ipcMain.handle(IpcChannels.STEAM_GET_VOTED_IDS, () => steam.getVotedUpItemIds())
  ipcMain.handle(IpcChannels.STEAM_GET_DISLIKED_IDS, () => steam.getVotedDownItemIds())
  ipcMain.handle(IpcChannels.STEAM_GET_FAVORITE_IDS, () => steam.getFavoriteItemIds())
  ipcMain.handle(IpcChannels.STEAM_GET_FAVORITE_STATUS, () => steam.getFavoriteStatus())
  ipcMain.handle(IpcChannels.STEAM_GET_FAILED_VOTES, () => steam.getFailedVotes())
  ipcMain.handle(IpcChannels.STEAM_CHECK_VOTE, (_e, itemId: string) => steam.refreshItemVote(BigInt(itemId)))
  ipcMain.handle(IpcChannels.STEAM_GET_AUTHOR_INFO, (_e, steamId: string) => steam.getAuthorInfo(steamId))
}

export function registerSteamHandlers(win: BrowserWindow): void {
  registerLockHandlers(win)
  void verify.restoreRepairStashes()
  registerSubscriptionHandlers(win)
  registerRepairHandlers(win)
  registerVoteHandlers()
  registerLookupHandlers()
}
