import * as fs from 'fs'
import * as path from 'path'
import type { WallpaperMeta } from '@shared/types'
import { openStore } from '../utils/safeStore'
import { listFilesWithSizes } from '../utils/fsutil'
import { backupMatchesSource, hasBackupFiles } from './backup.service'
import { serialQueue } from '../utils/concurrency'

export function getDirSize(dirPath: string): number {
  let total = 0
  try {
    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
      const full = path.join(dirPath, entry.name)
      if (entry.isDirectory()) {
        total += getDirSize(full)
      } else if (entry.isFile()) {
        try { total += fs.statSync(full).size } catch { }
      }
    }
  } catch { }
  return total
}

const SIZE_CHECK_BATCH = 4

// extra folders are often on HDDs, don't block the main process
export async function getDirSizeAsync(dirPath: string, skipShaderCache = false): Promise<number> {
  const files = await listFilesWithSizes(dirPath, { skipShaderCache, lenient: true })
  return files.reduce((total, file) => total + file.size, 0)
}

const backupChecks = new Map<string, { sourceDir: string; backupDir: string; stamp: string; holds: boolean }>()

async function folderStamp(dir: string): Promise<string> {
  const stat = await fs.promises.stat(dir).catch(() => null)
  return stat ? `${stat.mtimeMs}:${await newestEntryMtime(dir, stat.mtimeMs)}` : ''
}

// a folder that did not match is looked at again only after one of the two changed, hashing takes minutes
export async function backupHoldsEverything(id: string, sourceDir: string, backupDir: string): Promise<boolean> {
  const [sourceStamp, backupStamp] = await Promise.all([folderStamp(sourceDir), folderStamp(backupDir)])
  const stamp = `${sourceStamp}|${backupStamp}`
  const known = backupChecks.get(id)
  if (known && known.sourceDir === sourceDir && known.backupDir === backupDir && known.stamp === stamp) return known.holds
  const holds = (await hasBackupFiles(backupDir)) && (await backupMatchesSource(sourceDir, backupDir))
  backupChecks.set(id, { sourceDir, backupDir, stamp, holds })
  return holds
}

interface SizeSeen {
  mtimeMs: number
  projectMtimeMs: number
  size: number
}

const sizeStore = openStore<{ seen: Record<string, SizeSeen> }>({ name: 'size-cache', defaults: { seen: {} } })
const sizeSeen = new Map<string, SizeSeen>(Object.entries(sizeStore.get('seen')))

const NEWEST_MTIME_DEPTH = 3

async function newestEntryMtime(dir: string, folderMtimeMs: number, depth = NEWEST_MTIME_DEPTH): Promise<number> {
  let newest = folderMtimeMs
  const entries = await fs.promises.readdir(dir).catch(() => [] as string[])
  const stats = await Promise.all(entries.map((name) => fs.promises.stat(path.join(dir, name)).catch(() => null)))
  const nested: Promise<number>[] = []
  stats.forEach((stat, i) => {
    if (!stat) return
    if (stat.mtimeMs > newest) newest = stat.mtimeMs
    if (depth > 1 && stat.isDirectory()) nested.push(newestEntryMtime(path.join(dir, entries[i]), stat.mtimeMs, depth - 1))
  })
  for (const mtime of await Promise.all(nested)) if (mtime > newest) newest = mtime
  return newest
}

type SizePatches = { id: string; patch: Partial<WallpaperMeta> }[]

// scans and backup scans can overlap, one run at a time keeps them from repeating the walk and overwriting each other's cache
const inSizeQueue = serialQueue()

export function sizeRepairs(list: WallpaperMeta[], pruneUnlisted = false): Promise<SizePatches> {
  return inSizeQueue(() => measureSizes(list, pruneUnlisted))
}

async function measureSizes(list: WallpaperMeta[], pruneUnlisted: boolean): Promise<SizePatches> {
  const patches: SizePatches = []
  const measured = list.filter((w) => w.source !== 'workshop' && !w.downloading && w.localPath)
  let cacheChanged = false
  if (pruneUnlisted) {
    const listed = new Set(measured.map((w) => w.localPath))
    for (const dir of sizeSeen.keys()) {
      if (listed.has(dir)) continue
      sizeSeen.delete(dir)
      cacheChanged = true
    }
  }
  for (let i = 0; i < measured.length; i += SIZE_CHECK_BATCH) {
    await Promise.all(
      measured.slice(i, i + SIZE_CHECK_BATCH).map(async (w) => {
        const dir = w.localPath!
        const [stat, project] = await Promise.all([
          fs.promises.stat(dir).catch(() => null),
          fs.promises.stat(path.join(dir, 'project.json')).catch(() => null)
        ])
        if (!stat?.isDirectory()) return
        const projectMtimeMs = project?.mtimeMs ?? 0
        const mtimeMs = await newestEntryMtime(dir, stat.mtimeMs)
        const seen = sizeSeen.get(dir)
        if (seen && seen.mtimeMs === mtimeMs && seen.projectMtimeMs === projectMtimeMs && seen.size === w.fileSize) return
        const fileSize = await getDirSizeAsync(dir, true)
        // a folder that could not be read comes back as 0
        if (fileSize <= 0) return
        sizeSeen.set(dir, { mtimeMs, projectMtimeMs, size: fileSize })
        cacheChanged = true
        if (fileSize !== w.fileSize) patches.push({ id: w.id, patch: { fileSize } })
      })
    )
  }
  if (cacheChanged) sizeStore.set('seen', Object.fromEntries(sizeSeen))
  return patches
}

