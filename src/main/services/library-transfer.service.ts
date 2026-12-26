import { BrowserWindow } from 'electron'
import * as path from 'path'
import type { TransferFailure, WallpaperMeta } from '@shared/types'
import * as library from './library.service'
import { copyWallpaperFolder, hasBackupFiles, recoverInterruptedCopy, sameFileList, verifyOnDisk } from './backup.service'
import { getWallpapersInUse } from './display.service'
import { unsubscribeFromItem } from './steam.service'
import { leaveToBackup } from './steam-unsubscribe'
import { reportBlocked } from './workshop-lock.service'
import { exists } from '../utils/fsutil'
import { fsyncPath } from '../utils/fsync'
import { getExtraLibraryRoots } from '../utils/paths'
import { WorkshopLockedError, isInLockedWorkshop, removeWallpaperDir } from '../utils/workshopLockState'
import { t } from '../i18n'

export type TransferMode = 'copy' | 'move'

interface TransferResult {
  done: number
  alreadyThere: number
  failed: TransferFailure[]
}

const inFlight = new Set<string>()

function rebase(file: string | undefined, from: string, to: string): string | undefined {
  if (!file) return file
  const rel = path.relative(from, file)
  return rel.startsWith('..') || path.isAbsolute(rel) ? file : path.join(to, rel)
}

function refuseMove(id: string): never {
  reportBlocked('remove', id)
  throw new Error(t('workshopLock.blocked'))
}

function refuseWhileLocked(id: string, sourcePath: string): void {
  if (isInLockedWorkshop(sourcePath)) refuseMove(id)
}

function refuseWhileInUse(id: string): void {
  if (getWallpapersInUse().has(id)) {
    throw new Error('it is on a screen, or a playlist or schedule is switching to it right now')
  }
}

export async function forEachExclusively(
  ids: string[],
  busyReason: string,
  failedTo: (id: string) => string,
  work: (wallpaper: WallpaperMeta) => Promise<void>
): Promise<TransferFailure[]> {
  const failed: TransferFailure[] = []
  for (const id of ids) {
    const wallpaper = library.getWallpaper(id)
    if (!wallpaper) continue
    if (inFlight.has(id)) {
      failed.push({ id, title: wallpaper.title, reason: busyReason })
      continue
    }
    inFlight.add(id)
    try {
      await work(wallpaper)
    } catch (err) {
      console.error(`[Library] ${failedTo(id)} failed:`, err)
      failed.push({ id, title: wallpaper.title, reason: (err as Error).message })
    } finally {
      inFlight.delete(id)
    }
  }
  return failed
}

async function transferOne(
  wallpaper: WallpaperMeta,
  root: string,
  mode: TransferMode,
  win: BrowserWindow
): Promise<boolean> {
  const sourcePath = wallpaper.localPath ? path.resolve(wallpaper.localPath) : null
  if (!sourcePath || wallpaper.downloading || !(await hasBackupFiles(sourcePath))) {
    throw new Error('no complete local files')
  }
  if (path.dirname(sourcePath) === root) return false
  if (mode === 'move') {
    refuseWhileInUse(wallpaper.id)
    refuseWhileLocked(wallpaper.id, sourcePath)
  }

  const destDir = path.join(root, path.basename(sourcePath))
  await recoverInterruptedCopy(destDir)
  if (await exists(destDir)) {
    // reuse an identical copy from an earlier run, anything else is someone's data
    if (!(await verifyOnDisk(sourcePath, destDir))) {
      throw new Error(`a different folder ${destDir} already exists`)
    }
  } else {
    await copyWallpaperFolder(wallpaper.id, sourcePath, destDir, win, mode)
  }
  if (mode === 'copy') return true

  // make sure the final folder is complete before the original goes away
  if (!(await hasBackupFiles(destDir)) || !(await sameFileList(sourcePath, destDir).catch(() => false))) {
    throw new Error(`the copy at ${destDir} does not match the original, nothing was deleted`)
  }

  // the copy can take long enough for the folder to be locked or shown in the meantime, nothing is changed then
  refuseWhileInUse(wallpaper.id)
  refuseWhileLocked(wallpaper.id, sourcePath)

  // Steam would download a moved item again while subscribed
  if (wallpaper.source === 'workshop' && wallpaper.subscribed) {
    try {
      await unsubscribeFromItem(BigInt(wallpaper.id))
    } catch (err) {
      throw new Error(
        `copied to ${destDir}, but unsubscribing failed so the original was kept: ${(err as Error).message}`,
        { cause: err }
      )
    }
    if (isInLockedWorkshop(sourcePath)) {
      library.updateWallpaper(wallpaper.id, { subscribed: false, downloading: false, downloadFailed: false })
      reportBlocked('unsubscribe', wallpaper.id)
    }
    refuseWhileLocked(wallpaper.id, sourcePath)
  }

  const patch: Partial<WallpaperMeta> = {
    source: 'local',
    localPath: destDir,
    previewLocal: rebase(wallpaper.previewLocal, sourcePath, destDir),
    subscribed: false,
    downloading: false,
    downloadFailed: false
  }
  if (wallpaper.source === 'backup') {
    patch.backedUp = false
    patch.backupDir = undefined
  }
  library.updateWallpaper(wallpaper.id, patch)
  try {
    await removeWallpaperDir(sourcePath)
  } catch (err) {
    if (err instanceof WorkshopLockedError) refuseMove(wallpaper.id)
    throw err
  }
  await fsyncPath(path.dirname(sourcePath)).catch(() => {})
  return true
}

export async function transferWallpapers(
  ids: string[],
  libraryPath: string,
  mode: TransferMode,
  win: BrowserWindow
): Promise<TransferResult> {
  const root = path.resolve(libraryPath)
  if (!getExtraLibraryRoots().includes(root)) throw new Error(`${libraryPath} is not a library folder`)
  if (!(await exists(root))) throw new Error(`${libraryPath} is not available, is the drive mounted?`)

  let done = 0
  let alreadyThere = 0
  const failed = await forEachExclusively(ids, 'already being copied', (id) => `${mode} of ${id} to ${root}`, async (wallpaper) => {
    if (await transferOne(wallpaper, root, mode, win)) done++
    else alreadyThere++
  })
  return { done, alreadyThere, failed }
}

// only the user's own folders in a library folder, Workshop items go through unsubscribe and backups through the backup
async function deleteLocalOne(wallpaper: WallpaperMeta, remove: (id: string) => void): Promise<void> {
  if (wallpaper.source !== 'local' || !wallpaper.localPath) throw new Error('not a wallpaper of a library folder')
  const dir = path.resolve(wallpaper.localPath)
  const root = path.dirname(dir)
  if (!getExtraLibraryRoots().includes(root)) throw new Error(`${dir} is not in a library folder`)
  if (!(await exists(root))) throw new Error(`${root} is not available, is the drive mounted?`)
  refuseWhileInUse(wallpaper.id)
  await removeWallpaperDir(dir)
  await fsyncPath(root).catch(() => {})
  await leaveToBackup(wallpaper.id, wallpaper, remove)
}

export async function deleteLocalWallpapers(ids: string[]): Promise<{ removed: number; failed: TransferFailure[] }> {
  let removed = 0
  let unsaved = false
  const drop = (id: string): void => {
    library.dropWallpaper(id)
    unsaved = true
  }
  const failed = await forEachExclusively(ids, 'it is being copied or moved', (id) => `deleting ${id}`, async (wallpaper) => {
    await deleteLocalOne(wallpaper, drop)
    removed++
  })
  // the whole library is one file of megabytes, so it is written once for all of them
  if (unsaved) library.applyWallpaperChanges({})
  return { removed, failed }
}
