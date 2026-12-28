import * as fs from 'fs'
import * as path from 'path'
import type { BrowserWindow } from 'electron'
import { IpcChannels } from '@shared/ipc-channels'
import type { WallpaperMeta } from '@shared/types'
import * as steam from './steam.service'
import * as library from './library.service'
import * as verify from './workshop-verify.service'
import * as workshopLock from './workshop-lock.service'
import { isWallpaperEngineItem } from './workshop.service'
import { cancelPendingRemoval, removeLocalFiles } from './steam-unsubscribe'
import { downloadStarts, startDownloadPoll, subscribeAndDownload } from './steam-download'
import { exists } from '../utils/fsutil'
import { notifyWindow } from '../utils/notifyWindow'
import { getWorkshopPath } from '../utils/paths'
import { presetDependency } from '../utils/projectJson'
import { isWorkshopLocked } from '../utils/workshopLockState'
import { t } from '../i18n'

export const repairing = new Set<string>()

// dozens of repairs poll at once, a slower tick keeps the Steam host and the window quiet
const REPAIR_POLL_MS = 3000

export interface Repair {
  done: Promise<void>
}

// moves the copy aside and redownloads (resubscribing if needed); the old copy returns if nothing arrives
export async function repairItem(win: BrowserWindow, itemId: string): Promise<Repair | null> {
  if (isWorkshopLocked()) {
    workshopLock.reportBlocked('repair', itemId)
    throw new Error(t('workshopLock.blockedRepair'))
  }
  if (repairing.has(itemId)) return null
  repairing.add(itemId)
  cancelPendingRemoval(itemId)
  let started: Repair | null = null
  try {
    started = await startRepair(win, itemId)
    return started
  } finally {
    if (started) void started.done.finally(() => repairing.delete(itemId))
    else repairing.delete(itemId)
  }
}

// a preset whose base item is missing gets the base item instead of a new copy of itself
async function repairDependency(win: BrowserWindow, itemId: string, entry: WallpaperMeta): Promise<boolean> {
  const dependency = presetDependency(library.readProjectJson(entry.localPath!) ?? {})
  if (!dependency) return false
  if (!(await isWallpaperEngineItem(dependency))) {
    throw new Error(`Dependency ${dependency} is not a Wallpaper Engine workshop item, not subscribing to it`)
  }
  await subscribeAndDownload(win, dependency)
  library.updateWallpaper(itemId, { verifyProblem: undefined })
  notifyWindow(win, IpcChannels.EVENT_LIBRARY_CHANGED)
  return true
}

interface Job {
  win: BrowserWindow
  itemId: string
  dir: string
  stash: string
  wallpaper: WallpaperMeta | null
  stashed: boolean
  unsubscribed: boolean
}

function markEntry(job: Job, patch: Partial<WallpaperMeta>): void {
  if (library.getWallpaper(job.itemId)?.source === 'workshop') library.updateWallpaper(job.itemId, patch)
}

async function subscribeAgain(job: Job): Promise<void> {
  try {
    await steam.subscribeToItem(BigInt(job.itemId))
    job.unsubscribed = false
  } catch (err) {
    console.error(`[Steam] ${job.itemId}: could not be subscribed again:`, err)
  }
}

async function giveUp(job: Job): Promise<void> {
  if (job.unsubscribed) await subscribeAgain(job)
  const restored = job.stashed && (await verify.settleRepairStash(job.dir, job.stash))
  if (restored || library.readProjectJson(job.dir)) {
    await library.importWallpaperById(job.itemId)
    markEntry(job, { downloading: false, verifyProblem: restored ? job.wallpaper?.verifyProblem : undefined })
  } else {
    markEntry(job, { downloading: false, downloadFailed: true })
  }
  if (job.unsubscribed) markEntry(job, { subscribed: false })
  notifyWindow(job.win, IpcChannels.EVENT_LIBRARY_CHANGED)
}

async function restartDownload(job: Job): Promise<boolean> {
  const { itemId, dir, stash } = job
  const id = BigInt(itemId)
  // an interrupted repair may hold the only good copy
  await verify.settleRepairStash(dir, stash)
  job.stashed = await fs.promises.rename(dir, stash).then(
    () => true,
    () => false
  )
  const watchDir = job.stashed || !(await exists(dir)) ? dir : null
  markEntry(job, { downloading: true, downloadFailed: false })

  if ((await steam.downloadItem(id)) && (await downloadStarts(id, watchDir, 10_000))) return true
  console.log(`[Steam] ${itemId}: DownloadItem did not fetch the item again, renewing the subscription`)
  await steam.unsubscribeFromItem(id)
  job.unsubscribed = true
  await steam.subscribeToItem(id)
  job.unsubscribed = false
  await steam.downloadItem(id)
  return downloadStarts(id, watchDir, 30_000)
}

async function checkRepaired(job: Job): Promise<void> {
  const { itemId } = job
  await removeLocalFiles(job.stash)
  const imported = library.getWallpaper(itemId)
  if (!imported) return
  const check = await verify.checkItem(imported)
  if (check.problem) console.warn(`[Steam] ${itemId}: still ${check.problem} after downloading again${check.detail ? ` - ${check.detail}` : ''}`)
  library.updateWallpaper(itemId, { verifyProblem: check.problem ?? undefined })
  notifyWindow(job.win, IpcChannels.EVENT_LIBRARY_CHANGED)
}

async function startRepair(win: BrowserWindow, itemId: string): Promise<Repair | null> {
  const entry = library.getWallpaper(itemId)
  if (entry?.verifyProblem === 'missingDependency' && entry.localPath && (await repairDependency(win, itemId, entry))) {
    return { done: Promise.resolve() }
  }
  const wallpaper = entry?.source === 'workshop' ? entry : null
  if (!wallpaper && !(await steam.getSubscribedItems()).includes(itemId)) {
    throw new Error(`Wallpaper ${itemId} is not a workshop wallpaper`)
  }
  const dir = wallpaper?.localPath ?? path.join(getWorkshopPath(), itemId)
  const job: Job = { win, itemId, dir, stash: verify.repairStashOf(dir, itemId), wallpaper, stashed: false, unsubscribed: false }

  try {
    if (!(await restartDownload(job))) {
      console.warn(`[Steam] ${itemId}: Steam did not start downloading it`)
      await giveUp(job)
      return null
    }
  } catch (err) {
    await giveUp(job)
    if (job.unsubscribed) throw new Error(t('verify.repairUnsubscribed', { id: itemId, error: (err as Error).message }), { cause: err })
    throw err
  }

  const done = startDownloadPoll(win, itemId, REPAIR_POLL_MS)
    .then((result) => {
      if (result === 'unsubscribed') return removeLocalFiles(job.stash)
      return result === 'done' ? checkRepaired(job) : giveUp(job)
    })
    .catch((err: unknown) => { console.error(`[Steam] Repair of ${itemId} failed:`, err) })
  return { done }
}
