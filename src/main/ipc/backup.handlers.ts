import { ipcMain, dialog, BrowserWindow } from 'electron'
import * as path from 'path'
import { IpcChannels } from '@shared/ipc-channels'
import * as backup from '../services/backup.service'
import * as library from '../services/library.service'
import * as steam from '../services/steam.service'
import { getAutoUnsubscribeAfterBackup } from '../services/config.service'
import { reportBlocked } from '../services/workshop-lock.service'
import { t } from '../i18n'
import { samePlace } from '../utils/fsutil'
import { WorkshopLockedError, removeWallpaperDir } from '../utils/workshopLockState'

interface BackupItemResult {
  ok: boolean
  alreadyBackedUp: boolean
  unsubscribed: boolean
}

const inFlight = new Set<string>()

async function backupOne(id: string, win: BrowserWindow): Promise<BackupItemResult> {
  if (inFlight.has(id)) throw new Error(`Wallpaper ${id} is already being backed up`)
  inFlight.add(id)
  try {
    const wallpaper = library.getWallpaper(id)
    if (!wallpaper) throw new Error(`Wallpaper ${id} is not in the library`)
    if (wallpaper.source !== 'workshop') throw new Error(`Wallpaper ${id} is not a workshop wallpaper`)
    if (wallpaper.downloading) throw new Error(`Wallpaper ${id} is still downloading`)
    if (!wallpaper.localPath || !(await backup.hasBackupFiles(wallpaper.localPath))) {
      throw new Error(`Wallpaper ${id} has no complete local files to back up`)
    }
    const sourcePath = wallpaper.localPath

    const existingDir = backup.resolveBackupDir(wallpaper)
    if (existingDir && (await samePlace(sourcePath, existingDir))) throw new Error('Wallpaper already lives in the backup folder')
    const alreadyBackedUp =
      !!existingDir && (await backup.hasBackupFiles(existingDir)) && (await backup.backupMatchesSource(sourcePath, existingDir))
    if (alreadyBackedUp) await backup.bringPresetBase(sourcePath, path.dirname(existingDir), win, 'backup')
    const backupDir = alreadyBackedUp ? existingDir : await backup.backupWallpaper(id, sourcePath, win)
    library.updateWallpaper(id, { backedUp: true, backupDir, backupOutdated: false })

    let unsubscribed = false
    const presets = getAutoUnsubscribeAfterBackup() ? await backup.presetsUsing(sourcePath) : []
    if (presets.length > 0) console.log(`[Backup] ${id} stays subscribed, it is the base of ${presets.join(', ')}`)
    if (getAutoUnsubscribeAfterBackup() && presets.length === 0) {
      if (!(await backup.hasBackupFiles(backupDir))) {
        throw new Error(`Backup of ${id} is missing after copying, not unsubscribing`)
      }
      await steam.unsubscribeFromItem(BigInt(id))
      library.updateWallpaper(id, {
        source: 'backup',
        localPath: backupDir,
        previewLocal: await backup.previewInBackup(wallpaper, backupDir),
        subscribed: false,
        downloading: false,
        downloadFailed: false
      })
      if (path.resolve(sourcePath) !== path.resolve(backupDir)) {
        try {
          await removeWallpaperDir(sourcePath)
        } catch (err) {
          if (err instanceof WorkshopLockedError) reportBlocked('unsubscribe', id)
        }
      }
      unsubscribed = true
    }

    return { ok: true, alreadyBackedUp, unsubscribed }
  } finally {
    inFlight.delete(id)
  }
}

async function mayForget(win: BrowserWindow, reason: string): Promise<boolean> {
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning',
    message: reason,
    detail: t('backup.forgetDetail'),
    buttons: [t('backup.forgetKeep'), t('backup.forget')],
    defaultId: 0,
    cancelId: 0
  })
  return response === 1
}

export function registerBackupHandlers(win: BrowserWindow): void {
  ipcMain.handle(IpcChannels.BACKUP_ITEM, async (_e, itemId: string) => {
    return backupOne(itemId, win)
  })

  ipcMain.handle(IpcChannels.BACKUP_SELECTION, async (_e, itemIds: string[]) => {
    let backedUp = 0
    let alreadyBackedUp = 0
    let failed = 0
    let unsubscribed = 0
    let reason: string | undefined

    for (const id of backup.presetsFirst(itemIds)) {
      try {
        const result = await backupOne(id, win)
        if (result.alreadyBackedUp) alreadyBackedUp++
        else backedUp++
        if (result.unsubscribed) unsubscribed++
      } catch (err) {
        console.error(`[Backup] ${id}:`, err)
        failed++
        reason ??= (err as Error).message
      }
    }

    return { backedUp, alreadyBackedUp, failed, unsubscribed, reason }
  })

  ipcMain.handle(IpcChannels.BACKUP_SCAN, async () => {
    const result = await backup.scanBackupFolder()
    await backup.checkOutdatedBackups()
    return result
  })

  ipcMain.handle(IpcChannels.BACKUP_REMOVE, async (_e, itemIds: string[]) => {
    let removed = 0
    const keptDirs: string[] = []
    const reasons: string[] = []
    const unreachable = new Map<string, string>()
    for (const id of itemIds) {
      try {
        const { keptDir } = await backup.removeBackup(id)
        if (keptDir) keptDirs.push(keptDir)
        removed++
      } catch (err) {
        console.error(`[Backup] Failed to remove backup of ${id}:`, err)
        if (err instanceof backup.BackupDriveMissingError) unreachable.set(id, err.message)
        else reasons.push((err as Error).message)
      }
    }
    if (unreachable.size > 0 && (await mayForget(win, [...new Set(unreachable.values())].join('\n')))) {
      for (const id of unreachable.keys()) await backup.removeBackup(id, true)
      removed += unreachable.size
    } else {
      reasons.push(...unreachable.values())
    }
    return { removed, failed: reasons.length, keptDirs, reason: reasons[0] }
  })
}
