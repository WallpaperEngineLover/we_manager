import { BrowserWindow } from 'electron'
import * as fs from 'fs'
import * as path from 'path'
import { IpcChannels } from '@shared/ipc-channels'
import type { BackupProgressEvent, WallpaperMeta } from '@shared/types'
import { getConfiguredBackupPath } from './config.service'
import * as library from './library.service'
import { containedPath } from '../utils/contained'
import { readProjectJson } from '../utils/projectJson'
import { normalizeType } from './library.service'
import { fsyncPath } from '../utils/fsync'
import { exists, isDir } from '../utils/fsutil'
import { dropPageCache, hashFile, syncFilesystem, walkDirs, walkFiles } from './backup-disk'
import { notifyWindow } from '../utils/notifyWindow'
import { removeWallpaperDir } from '../utils/workshopLockState'

function getBackupDir(id: string): string {
  const backupPath = getConfiguredBackupPath()
  if (!backupPath) throw new Error('Backup path must be configured before backing up')
  return path.join(backupPath, id)
}

export function resolveBackupDir(wallpaper: WallpaperMeta): string | null {
  if (wallpaper.source === 'backup' && wallpaper.localPath) return wallpaper.localPath
  if (wallpaper.backupDir) return wallpaper.backupDir
  try {
    return getBackupDir(wallpaper.id)
  } catch {
    return null
  }
}

// project.json names come from Windows, where "Preview.JPG" finds preview.jpg
async function findFileIgnoringCase(dir: string, rel: string): Promise<string | undefined> {
  const exact = containedPath(dir, rel)
  if (!exact) return undefined
  if (await exists(exact)) return exact
  const parent = path.dirname(exact)
  const name = path.basename(exact).toLowerCase()
  try {
    const match = (await fs.promises.readdir(parent)).find((f) => f.toLowerCase() === name)
    return match ? path.join(parent, match) : undefined
  } catch {
    return undefined
  }
}

export async function previewInBackup(wallpaper: WallpaperMeta, dir: string): Promise<string | undefined> {
  if (wallpaper.previewLocal && wallpaper.localPath) {
    const rel = path.relative(wallpaper.localPath, wallpaper.previewLocal)
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel) && (await exists(path.join(dir, rel)))) {
      return path.join(dir, rel)
    }
  }
  const pj = await readProjectJson(dir)
  const named = pj?.preview ? await findFileIgnoringCase(dir, pj.preview) : undefined
  if (named) return named
  try {
    const any = (await fs.promises.readdir(dir)).find((f) => /^preview\.(png|jpe?g|gif|webp|bmp)$/i.test(f))
    return any ? path.join(dir, any) : undefined
  } catch {
    return undefined
  }
}

export async function hasBackupFiles(dir: string | null): Promise<boolean> {
  return !!dir && (await isDir(dir)) && (await exists(path.join(dir, 'project.json')))
}

 type FolderProblem = 'missingFolder' | 'brokenProject' | 'missingMainFile'

export async function findFolderProblem(dir: string): Promise<{ code: FolderProblem; detail: string } | null> {
  if (!(await isDir(dir))) return { code: 'missingFolder', detail: 'folder is missing' }
  const pj = await readProjectJson(dir)
  if (!pj) return { code: 'brokenProject', detail: 'project.json is missing or unreadable' }
  if (!pj.file) return null
  if (await exists(path.join(dir, pj.file))) return null
  if (normalizeType(pj.type) === 'scene' && (await fs.promises.readdir(dir)).some((f) => f.endsWith('.pkg'))) {
    return null
  }
  return { code: 'missingMainFile', detail: `${pj.file} is missing` }
}

export async function findBackupProblem(dir: string): Promise<string | null> {
  return (await findFolderProblem(dir))?.detail ?? null
}

export async function sameFileList(sourcePath: string, backupDir: string): Promise<boolean> {
  const [src, dst] = await Promise.all([walkFiles(sourcePath), walkFiles(backupDir)])
  const dstSizes = new Map(dst.map((f) => [f.relPath, f.size]))
  return src.length === dst.length && src.every((f) => dstSizes.get(f.relPath) === f.size)
}

function sendProgress(win: BrowserWindow, progress: BackupProgressEvent): void {
  notifyWindow(win, IpcChannels.EVENT_BACKUP_PROGRESS, progress)
}

function percent(done: number, total: number): number {
  return total > 0 ? Math.round((done / total) * 100) : 100
}

export async function backupMatchesSource(sourcePath: string, backupDir: string): Promise<boolean> {
  let src: { relPath: string; size: number }[]
  let dst: { relPath: string; size: number }[]
  try {
    ;[src, dst] = await Promise.all([walkFiles(sourcePath), walkFiles(backupDir)])
  } catch {
    return false
  }
  if (src.length !== dst.length) return false
  const dstSizes = new Map(dst.map((f) => [f.relPath, f.size]))
  if (src.some((f) => dstSizes.get(f.relPath) !== f.size)) return false

  for (const file of src) {
    const [a, b] = await Promise.all([
      hashFile(path.join(sourcePath, file.relPath)),
      hashFile(path.join(backupDir, file.relPath))
    ])
    if (a !== b) return false
  }
  return true
}

export async function verifyOnDisk(sourcePath: string, destDir: string): Promise<boolean> {
  try {
    for (const file of await walkFiles(destDir)) await fsyncPath(path.join(destDir, file.relPath))
    for (const dir of await walkDirs(destDir)) await fsyncPath(dir)
  } catch {
    return false
  }
  await syncFilesystem(destDir)
  await dropPageCache(destDir)
  return backupMatchesSource(sourcePath, destDir)
}

function swapPaths(destDir: string): { stagingDir: string; oldDir: string; verifiedMark: string } {
  const root = path.dirname(destDir)
  const name = path.basename(destDir)
  return {
    stagingDir: path.join(root, `.${name}.partial`),
    oldDir: path.join(root, `.${name}.old`),
    verifiedMark: path.join(root, `.${name}.verified`)
  }
}

const SWAP_SUFFIX = /^\.(.+)\.(partial|old|verified)$/

const activeCopies = new Set<string>()

export async function recoverInterruptedCopy(destDir: string): Promise<void> {
  if (activeCopies.has(path.resolve(destDir))) return
  await recoverSwap(destDir)
}

function removeTree(p: string): Promise<void> {
  return fs.promises.rm(p, { recursive: true, force: true })
}

async function recoverSwap(destDir: string): Promise<void> {
  const { stagingDir, oldDir, verifiedMark } = swapPaths(destDir)
  const [hasDest, hasOld, hasStaging, isVerified] = await Promise.all([
    exists(destDir),
    exists(oldDir),
    exists(stagingDir),
    exists(verifiedMark)
  ])
  if (!hasOld && !hasStaging && !isVerified) return

  if (!hasDest && isVerified && hasStaging) {
    await fs.promises.rename(stagingDir, destDir)
    console.warn(`[Backup] Finished an interrupted copy of ${destDir}`)
  } else if (!hasDest && hasOld) {
    await fs.promises.rename(oldDir, destDir)
    console.warn(`[Backup] Restored ${destDir} from the copy an interrupted update had set aside`)
  }
  await fsyncPath(path.dirname(destDir)).catch(() => {})
  await Promise.all([removeTree(oldDir), removeTree(stagingDir), removeTree(verifiedMark)])
}

export async function recoverInterruptedCopies(root: string): Promise<void> {
  let names: Set<string>
  try {
    names = new Set((await fs.promises.readdir(root)).flatMap((entry) => SWAP_SUFFIX.exec(entry)?.[1] ?? []))
  } catch {
    return
  }
  for (const name of names) {
    await recoverInterruptedCopy(path.join(root, name)).catch((err: unknown) => { console.error(`[Backup] Could not recover ${name} in ${root}:`, err) }
    )
  }
}

export async function recoverInterruptedCopiesIn(roots: string[]): Promise<void> {
  for (const root of new Set(roots)) await recoverInterruptedCopies(root)
}

export async function backupWallpaper(
  id: string,
  sourcePath: string,
  win: BrowserWindow
): Promise<string> {
  const destDir = getBackupDir(id)
  if (path.resolve(sourcePath) === path.resolve(destDir)) {
    throw new Error('Wallpaper already lives in the backup folder')
  }
  return copyWallpaperFolder(id, sourcePath, destDir, win, 'backup')
}

// staged, fsynced copy, hash-checked against the source before it replaces destDir
export async function copyWallpaperFolder(
  id: string,
  sourcePath: string,
  destDir: string,
  win: BrowserWindow,
  action: BackupProgressEvent['action']
): Promise<string> {
  const key = path.resolve(destDir)
  if (activeCopies.has(key)) throw new Error(`${destDir} is already being written`)
  activeCopies.add(key)
  try {
    return await stageAndSwap(id, sourcePath, destDir, win, action)
  } finally {
    activeCopies.delete(key)
  }
}

async function stageAndSwap(
  id: string,
  sourcePath: string,
  destDir: string,
  win: BrowserWindow,
  action: BackupProgressEvent['action']
): Promise<string> {
  const destRoot = path.dirname(destDir)
  const { stagingDir, oldDir, verifiedMark } = swapPaths(destDir)

  const files = await walkFiles(sourcePath)
  if (!files.some((f) => f.relPath === 'project.json')) {
    throw new Error('Source folder has no project.json, refusing to copy an incomplete wallpaper')
  }
  const bytesTotal = files.reduce((sum, f) => sum + f.size, 0)

  await fs.promises.mkdir(destRoot, { recursive: true })
  await recoverSwap(destDir)
  await fs.promises.mkdir(stagingDir)

  let bytesDone = 0
  try {
    for (const file of files) {
      const srcFile = path.join(sourcePath, file.relPath)
      const destFile = path.join(stagingDir, file.relPath)

      let srcStat: fs.Stats
      try {
        srcStat = await fs.promises.stat(srcFile)
      } catch {
        throw new Error(`Source file is gone, refusing to copy: ${file.relPath}`)
      }
      if (!srcStat.isFile() || srcStat.size !== file.size) {
        throw new Error(`Source file changed since it was scanned, refusing to copy: ${file.relPath}`)
      }

      await fs.promises.mkdir(path.dirname(destFile), { recursive: true })
      await fs.promises.copyFile(srcFile, destFile)
      // copyFile keeps the mode, a copy out of the locked workshop folder would be read-only too
      if (!(srcStat.mode & 0o200)) await fs.promises.chmod(destFile, (srcStat.mode & 0o7777) | 0o200)
      await fsyncPath(destFile)
      bytesDone += file.size
      sendProgress(win, {
        itemId: id,
        action,
        bytesCopied: bytesDone,
        bytesTotal,
        percentage: percent(bytesDone, bytesTotal),
        status: 'copying'
      })
    }
    for (const dir of await walkDirs(stagingDir)) await fsyncPath(dir)
    await syncFilesystem(stagingDir)
    await dropPageCache(stagingDir)

    bytesDone = 0
    for (const file of files) {
      const destFile = path.join(stagingDir, file.relPath)
      const destSize = (await fs.promises.stat(destFile)).size
      if (destSize !== file.size) {
        throw new Error(
          `Verification failed for ${file.relPath}: expected ${file.size} bytes, got ${destSize}`
        )
      }
      const [srcHash, destHash] = await Promise.all([
        hashFile(path.join(sourcePath, file.relPath)),
        hashFile(destFile)
      ])
      if (srcHash !== destHash) {
        throw new Error(`Verification failed for ${file.relPath}: hash mismatch`)
      }
      bytesDone += file.size
      sendProgress(win, {
        itemId: id,
        action,
        bytesCopied: bytesDone,
        bytesTotal,
        percentage: percent(bytesDone, bytesTotal),
        status: 'verifying'
      })
    }

    await fs.promises.writeFile(verifiedMark, '')
    await fsyncPath(verifiedMark)
    await fsyncPath(destRoot)
    const hadOld = await exists(destDir)
    if (hadOld) await fs.promises.rename(destDir, oldDir)
    try {
      await fs.promises.rename(stagingDir, destDir)
    } catch (err) {
      if (hadOld) await fs.promises.rename(oldDir, destDir)
      throw err
    }
    await fsyncPath(destRoot)
    await Promise.all([removeTree(oldDir), removeTree(verifiedMark)])
    await syncFilesystem(destRoot)
  } catch (err) {
    await Promise.all([removeTree(stagingDir), removeTree(verifiedMark)].map((removal) => removal.catch(() => {})))
    sendProgress(win, {
      itemId: id,
      action,
      bytesCopied: bytesDone,
      bytesTotal,
      percentage: 0,
      status: 'error',
      message: (err as Error).message
    })
    throw err
  }

  sendProgress(win, { itemId: id, action, bytesCopied: bytesTotal, bytesTotal, percentage: 100, status: 'completed' })
  return destDir
}

function isDeletableBackupDir(wallpaper: WallpaperMeta, dir: string): boolean {
  const resolved = path.resolve(dir)
  if (wallpaper.backupDir && path.resolve(wallpaper.backupDir) === resolved) return true
  if (wallpaper.source === 'backup' && path.basename(resolved) === wallpaper.id) return true
  const backupPath = getConfiguredBackupPath()
  return !!backupPath && path.dirname(resolved) === path.resolve(backupPath)
}

export async function removeBackup(id: string): Promise<{ keptDir: string | null }> {
  const wallpaper = library.getWallpaper(id)
  if (!wallpaper) return { keptDir: null }
  const dir = resolveBackupDir(wallpaper)
  let keptDir: string | null = null

  if (dir && (await exists(dir))) {
    const isWorkshopCopy =
      wallpaper.source !== 'backup' && !!wallpaper.localPath && path.resolve(wallpaper.localPath) === path.resolve(dir)
    if (isWorkshopCopy || !isDeletableBackupDir(wallpaper, dir)) {
      keptDir = dir
      console.warn(`[Backup] Not deleting ${dir} for ${id}, only dropping the reference`)
    } else {
      await removeWallpaperDir(dir)
    }
  }

  if (wallpaper.source === 'backup') {
    library.deleteWallpaper(id)
  } else {
    library.updateWallpaper(id, { backedUp: false, backupDir: undefined })
  }
  return { keptDir }
}

export { scanBackupFolder, checkOutdatedBackups } from './backup-scan'
