import * as fs from 'fs'
import * as path from 'path'
import { setTimeout as sleep } from 'timers/promises'
import type { WallpaperMeta } from '@shared/types'
import * as steam from './steam.service'
import * as library from './library.service'
import * as backup from './backup.service'
import { looksUnmounted, samePlace } from '../utils/fsutil'
import { WorkshopLockedError, isInLockedWorkshop, removeWallpaperDir } from '../utils/workshopLockState'

const pendingRemoval = new Map<string, symbol>()

export function cancelPendingRemoval(itemId: string): void {
  pendingRemoval.delete(itemId)
}

// async so a hung mount doesn't block the main process
export async function removeLocalFiles(dir: string): Promise<void> {
  try { await removeWallpaperDir(dir) } catch { }
}

// Steam still works on the folder for a moment after an unsubscribe and can put files back
async function removeUnsubscribedFiles(itemId: string, dir: string): Promise<void> {
  if (isInLockedWorkshop(dir)) return
  const mine = Symbol(itemId)
  pendingRemoval.set(itemId, mine)
  const current = (): boolean => pendingRemoval.get(itemId) === mine
  let missing = 0
  try {
    for (let attempt = 0; attempt < 6 && current(); attempt++) {
      await sleep(2000)
      if (!current()) return
      let subscribed: string[]
      try {
        subscribed = await steam.getSubscribedItems()
      } catch {
        continue
      }
      if (!current()) return
      if (subscribed.includes(itemId)) continue
      await removeLocalFiles(dir)
      missing = fs.existsSync(dir) ? 0 : missing + 1
      if (missing >= 2) return
    }
    if (fs.existsSync(dir) && current()) console.warn(`[Steam] Could not remove ${dir} after unsubscribing`)
  } finally {
    if (current()) pendingRemoval.delete(itemId)
  }
}

/** Once the files are gone: a backup takes over the entry with its settings, folders and playlist slots, else it goes too */
export async function leaveToBackup(
  itemId: string,
  wallpaper: WallpaperMeta | null | undefined,
  remove: (id: string) => void = library.deleteWallpaper
): Promise<void> {
  const backupDir = wallpaper?.backedUp ? backup.resolveBackupDir(wallpaper) : null
  // on an unplugged drive the backup cannot be seen, it is still there
  if (wallpaper && backupDir && ((await backup.hasBackupFiles(backupDir)) || (await looksUnmounted(path.dirname(backupDir))))) {
    library.updateWallpaper(itemId, {
      source: 'backup',
      localPath: backupDir,
      previewLocal: await backup.previewInBackup(wallpaper, backupDir),
      backupDir,
      subscribed: false,
      downloading: false,
      downloadFailed: false
    })
  } else {
    if (wallpaper?.backedUp) console.warn(`[Library] Backup of ${itemId} not found at ${backupDir}, removing the entry`)
    remove(itemId)
  }
}

export async function finishUnsubscribe(itemId: string, wallpaper: WallpaperMeta | null | undefined): Promise<void> {
  const backupDir = wallpaper?.backedUp ? backup.resolveBackupDir(wallpaper) : null
  const isItsBackup = !!wallpaper?.localPath && !!backupDir && (await samePlace(wallpaper.localPath, backupDir).catch(() => true))
  if (wallpaper?.localPath && !isItsBackup) {
    try {
      await removeWallpaperDir(wallpaper.localPath)
    } catch (err) {
      if (err instanceof WorkshopLockedError) throw err
    }
    void removeUnsubscribedFiles(itemId, wallpaper.localPath)
  }
  await leaveToBackup(itemId, wallpaper)
}
