import { BrowserWindow } from 'electron'
import * as fs from 'fs'
import * as path from 'path'
import { IpcChannels } from '@shared/ipc-channels'
import type { BackupProgressEvent, WallpaperMeta } from '@shared/types'
import { getConfiguredBackupPath } from './config.service'
import * as library from './library.service'
import { isInsideDir } from '../utils/contained'
import { presetBaseDir, readProjectJson } from '../utils/projectJson'
import { normalizeType } from './library.service'
import { fsyncPath } from '../utils/fsync'
import { exists, findIgnoringCase, isDir, isGone, samePlace, type FileWithSize } from '../utils/fsutil'
import { isWorkshopId } from '../utils/localLibrary'
import { isDriveMissing } from '../utils/mounts'
import { dropPageCache, findLink, hashFile, syncFilesystem, walkDirs, walkFiles } from './backup-disk'
import { notifyWindow } from '../utils/notifyWindow'
import { removeWallpaperDir } from '../utils/workshopLockState'
import { t } from '../i18n'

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

export async function previewInBackup(wallpaper: WallpaperMeta, dir: string): Promise<string | undefined> {
  if (wallpaper.previewLocal && wallpaper.localPath && isInsideDir(wallpaper.localPath, wallpaper.previewLocal)) {
    const copy = path.join(dir, path.relative(wallpaper.localPath, wallpaper.previewLocal))
    if (await exists(copy)) return copy
  }
  const pj = await readProjectJson(dir)
  const named = pj?.preview ? await findIgnoringCase(dir, pj.preview) : undefined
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
  if ((await exists(path.join(dir, pj.file))) || (await findIgnoringCase(dir, pj.file))) return null
  if (normalizeType(pj.type, pj.file) === 'scene' && (await fs.promises.readdir(dir)).some((f) => f.endsWith('.pkg'))) {
    return null
  }
  return { code: 'missingMainFile', detail: `${pj.file} is missing` }
}

export async function findBackupProblem(dir: string): Promise<string | null> {
  return (await findFolderProblem(dir))?.detail ?? null
}

async function matchingFiles(sourcePath: string, backupDir: string): Promise<FileWithSize[] | null> {
  const [src, dst] = await Promise.all([walkFiles(sourcePath), walkFiles(backupDir)])
  const dstSizes = new Map(dst.map((f) => [f.relPath, f.size]))
  return src.length === dst.length && src.every((f) => dstSizes.get(f.relPath) === f.size) ? src : null
}

export async function sameFileList(sourcePath: string, backupDir: string): Promise<boolean> {
  return (await matchingFiles(sourcePath, backupDir)) !== null
}

function percent(done: number, total: number): number {
  return total > 0 ? Math.round((done / total) * 100) : 100
}

export async function backupMatchesSource(sourcePath: string, backupDir: string): Promise<boolean> {
  // a link is not part of the copy, so there is something only the source has
  const files = await findLink(sourcePath).then((link) => (link ? null : matchingFiles(sourcePath, backupDir))).catch(() => null)
  if (!files) return false

  for (const file of files) {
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

const isEmptyFile = (p: string): Promise<boolean> => fs.promises.stat(p).then((st) => st.isFile() && st.size === 0, () => false)

// older versions copied project.json at any point, so it can be missing from what they left
function isKnownFolder(name: string): boolean {
  return isWorkshopId(name) || library.getAllWallpapers().some((w) => w.id === name || (!!w.localPath && path.basename(w.localPath) === name))
}

// a sweep over a whole folder only takes what is surely ours, the user can have a ".config.old" of their own there
async function recoverSwap(destDir: string, sweeping = false): Promise<void> {
  const { stagingDir, oldDir, verifiedMark } = swapPaths(destDir)
  const isOurs = !sweeping || isKnownFolder(path.basename(destDir))
  const [hasDest, hasOld, hasStaging, isVerified] = await Promise.all([
    isGone(destDir).then((gone) => !gone),
    hasBackupFiles(oldDir),
    isOurs ? isDir(stagingDir) : hasBackupFiles(stagingDir),
    isEmptyFile(verifiedMark)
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
  const isRecovered = await hasBackupFiles(destDir)
  await Promise.all([
    hasOld && isRecovered && removeTree(oldDir),
    hasStaging && removeTree(stagingDir),
    isVerified && removeTree(verifiedMark)
  ])
}

export async function recoverInterruptedCopies(root: string): Promise<void> {
  let names: Set<string>
  try {
    names = new Set((await fs.promises.readdir(root)).flatMap((entry) => SWAP_SUFFIX.exec(entry)?.[1] ?? []))
  } catch {
    return
  }
  for (const name of names) {
    const destDir = path.join(root, name)
    if (activeCopies.has(path.resolve(destDir))) continue
    await recoverSwap(destDir, true).catch((err: unknown) => { console.error(`[Backup] Could not recover ${name} in ${root}:`, err) })
  }
}

export async function recoverInterruptedCopiesIn(roots: string[]): Promise<void> {
  await Promise.all([...new Set(roots)].map(recoverInterruptedCopies))
}

export class BackupDriveMissingError extends Error {
  constructor(root: string) {
    super(t('backup.driveMissing', { path: root }))
  }
}

// a preset plays only with the wallpaper it builds on in the folder beside it
export async function bringPresetBase(sourcePath: string, destRoot: string, win: BrowserWindow, action: BackupProgressEvent['action']): Promise<void> {
  const pj = await readProjectJson(sourcePath)
  const baseDir = pj && !pj.file ? presetBaseDir(sourcePath, pj) : null
  if (!baseDir || !(await hasBackupFiles(baseDir))) return
  const id = path.basename(baseDir)
  const destDir = path.join(destRoot, id)
  await recoverInterruptedCopy(destDir)
  if (await hasBackupFiles(destDir)) return
  if (!(await isGone(destDir))) throw new Error(`a different folder ${destDir} already exists`)
  await copyWallpaperFolder(id, baseDir, destDir, win, action)
}

export async function presetsUsing(dir: string): Promise<string[]> {
  const base = path.resolve(dir)
  const titles: string[] = []
  for (const w of library.getAllWallpapers()) {
    if (w.file || !w.localPath || path.dirname(path.resolve(w.localPath)) !== path.dirname(base)) continue
    const pj = await readProjectJson(w.localPath)
    if (pj && !pj.file && presetBaseDir(w.localPath, pj) === base) titles.push(w.title)
  }
  return titles
}

/** A preset takes a copy of its base along, so of both in one go the base can only leave after it */
export function presetsFirst(ids: string[]): string[] {
  const isPreset = (id: string): boolean => {
    const wallpaper = library.getWallpaper(id)
    return !!wallpaper && !wallpaper.file
  }
  return [...ids.filter(isPreset), ...ids.filter((id) => !isPreset(id))]
}

export async function refuseLinks(dir: string): Promise<void> {
  const link = await findLink(dir)
  if (link) throw new Error(t('transfer.hasLink', { file: path.relative(dir, link) }))
}

export async function backupWallpaper(
  id: string,
  sourcePath: string,
  win: BrowserWindow
): Promise<string> {
  const destDir = getBackupDir(id)
  if (await samePlace(sourcePath, destDir)) throw new Error('Wallpaper already lives in the backup folder')
  const root = path.dirname(destDir)
  if (await isDriveMissing(root)) throw new BackupDriveMissingError(root)
  await bringPresetBase(sourcePath, root, win, 'backup')
  return copyWallpaperFolder(id, sourcePath, destDir, win, 'backup')
}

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

  await refuseLinks(sourcePath)
  const files = await walkFiles(sourcePath)
  if (!files.some((f) => f.relPath === 'project.json')) {
    throw new Error('Source folder has no project.json, refusing to copy an incomplete wallpaper')
  }
  // first, so that what an interrupted copy leaves is known as ours
  files.sort((a, b) => Number(b.relPath === 'project.json') - Number(a.relPath === 'project.json'))
  const bytesTotal = files.reduce((sum, f) => sum + f.size, 0)

  await fs.promises.mkdir(destRoot, { recursive: true })
  await recoverSwap(destDir)
  await fs.promises.mkdir(stagingDir)

  let bytesDone = 0
  const report = (status: BackupProgressEvent['status'], extra: Partial<BackupProgressEvent> = {}): void => {
    const progress: BackupProgressEvent = { itemId: id, action, percentage: percent(bytesDone, bytesTotal), status, ...extra }
    notifyWindow(win, IpcChannels.EVENT_BACKUP_PROGRESS, progress)
  }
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
      report('copying')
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
      report('verifying')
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
    report('error', { percentage: 0, message: (err as Error).message })
    throw err
  }

  report('completed')
  return destDir
}

function isDeletableBackupDir(wallpaper: WallpaperMeta, dir: string): boolean {
  const resolved = path.resolve(dir)
  if (wallpaper.backupDir && path.resolve(wallpaper.backupDir) === resolved) return true
  if (wallpaper.source === 'backup' && path.basename(resolved) === wallpaper.id) return true
  const backupPath = getConfiguredBackupPath()
  return !!backupPath && path.dirname(resolved) === path.resolve(backupPath)
}

/** `entryOnly` forgets the backup and leaves every file alone, for one whose drive will not come back */
export async function removeBackup(id: string, entryOnly = false): Promise<{ keptDir: string | null }> {
  const wallpaper = library.getWallpaper(id)
  if (!wallpaper) return { keptDir: null }
  const dir = entryOnly ? null : resolveBackupDir(wallpaper)
  let keptDir: string | null = null

  if (dir && (await isDriveMissing(path.dirname(dir)))) throw new BackupDriveMissingError(path.dirname(dir))
  if (dir && !(await isGone(dir))) {
    const isWorkshopCopy =
      wallpaper.source !== 'backup' && !!wallpaper.localPath && (await samePlace(wallpaper.localPath, dir))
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
