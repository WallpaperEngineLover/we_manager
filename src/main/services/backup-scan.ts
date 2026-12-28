import * as fs from 'fs'
import * as path from 'path'
import type { WallpaperMeta } from '@shared/types'
import { forEachLimit } from '../utils/concurrency'
import { exists, findIgnoringCase, isDir, isGone, looksUnmounted, samePlace } from '../utils/fsutil'
import { readProjectJson } from '../utils/projectJson'
import { walkFiles } from './backup-disk'
import {
  findBackupProblem,
  hasBackupFiles,
  previewInBackup,
  recoverInterruptedCopies,
  resolveBackupDir,
  sameFileList
} from './backup.service'
import { getConfiguredBackupPath } from './config.service'
import * as library from './library.service'
import { deriveRatingFromTags, normalizeRating, normalizeType, stricterRating } from './library.service'
import type { WallpaperPatch } from './library-records'

async function buildBackupMeta(id: string, localPath: string, existing?: WallpaperMeta): Promise<WallpaperMeta> {
  const [pj, files] = await Promise.all([readProjectJson(localPath), walkFiles(localPath)])
  const now = Date.now()
  const fromProject = stricterRating(normalizeRating(pj?.contentrating), deriveRatingFromTags(pj?.tags ?? []))
  const { downloading: _d, downloadFailed: _df, ...kept } = existing ?? {}
  return {
    ...kept,
    id,
    title: pj?.title ?? existing?.title ?? `Wallpaper ${id}`,
    type: normalizeType(pj?.type, pj?.file),
    contentRating: stricterRating(fromProject, existing?.contentRating),
    description: pj?.description ?? existing?.description,
    previewLocal: await findIgnoringCase(localPath, pj?.preview),
    localPath,
    file: pj?.file,
    fileSize: files.reduce((sum, f) => sum + f.size, 0),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    subscribed: false,
    appliedCount: existing?.appliedCount ?? 0,
    source: 'backup',
    tags: pj?.tags ?? existing?.tags ?? [],
    categories: existing?.categories ?? [],
    backedUp: true,
    backupOutdated: undefined,
    backupDir: localPath,
    hdr: undefined,
    hrtf: undefined,
    verifyProblem: undefined
  }
}

const SCAN_CONCURRENCY = 4

async function previewRepair(w: WallpaperMeta): Promise<Partial<WallpaperMeta> | null> {
  const patch: Partial<WallpaperMeta> = {}
  if (w.customPreview && !(await exists(w.customPreview))) {
    patch.customPreview = undefined
    patch.useOriginalPreview = false
  }
  if (!w.previewLocal || !(await exists(w.previewLocal))) {
    const dirs = [w.localPath, resolveBackupDir(w)].filter((d): d is string => !!d)
    let mounted = false
    for (const dir of new Set(dirs.map((d) => path.resolve(d)))) {
      if (!(await isDir(dir))) continue
      mounted = true
      const found = await previewInBackup(w, dir)
      if (found) {
        patch.previewLocal = found
        break
      }
    }
    if (!patch.previewLocal && mounted && w.previewLocal) patch.previewLocal = undefined
  }
  return Object.keys(patch).length > 0 ? patch : null
}

async function previewRepairs(wallpapers: WallpaperMeta[]): Promise<WallpaperPatch[]> {
  const patches: WallpaperPatch[] = []
  await forEachLimit(
    wallpapers.filter((w) => !w.downloading),
    SCAN_CONCURRENCY,
    async (w) => {
      const patch = await previewRepair(w)
      if (patch) patches.push({ id: w.id, patch })
    }
  )
  return patches
}

interface ScanResult {
  imported: number
  skipped: number
  linked: number
  removed: number
  unlinked: number
  previewsFixed: number
  corrupted: string[]
}

interface ScanChanges {
  upserts: WallpaperMeta[]
  patches: WallpaperPatch[]
  deletes: string[]
}

type ProblemOf = (dir: string) => Promise<string | null>

function cachedProblems(): ProblemOf {
  const problems = new Map<string, Promise<string | null>>()
  return (dir) => {
    const key = path.resolve(dir)
    if (!problems.has(key)) problems.set(key, findBackupProblem(dir))
    return problems.get(key)!
  }
}

// with the workshop or a library folder set as the backup folder
const isOwnFolderOf = async (w: WallpaperMeta, dir: string): Promise<boolean> =>
  w.source !== 'backup' && !!w.localPath && (await samePlace(w.localPath, dir).catch(() => true))

async function dropBrokenBackups(wallpapers: Map<string, WallpaperMeta>, problemOf: ProblemOf, changes: ScanChanges, result: ScanResult) {
  const referenced = [...wallpapers.values()].filter((w) => (w.source === 'backup' || w.backedUp) && !w.downloading)
  await forEachLimit(referenced, SCAN_CONCURRENCY, async (w) => {
    const dir = resolveBackupDir(w)
    // the drive holding it is not mounted
    if (dir && (await looksUnmounted(path.dirname(dir)))) return
    const reason = !dir ? 'no backup folder' : (await isOwnFolderOf(w, dir)) ? 'it is the wallpaper itself' : await problemOf(dir)
    if (!reason) return
    // a file that is damaged or cannot be read right now costs an entry its settings
    if (w.source === 'backup' && dir && !(await isGone(dir)) && !(await readProjectJson(dir)) && !(await isGone(path.join(dir, 'project.json')))) return
    console.warn(`[Backup] Dropping broken backup of ${w.id} at ${dir}: ${reason}`)
    if (w.source === 'backup') {
      changes.deletes.push(w.id)
      result.removed++
    } else {
      changes.patches.push({ id: w.id, patch: { backedUp: false, backupDir: undefined } })
      result.unlinked++
    }
  })
}

function isCurrentBackupEntry(existing: WallpaperMeta | undefined, dir: string): boolean {
  return (
    existing?.source === 'backup' &&
    existing.fileSize !== undefined &&
    path.resolve(existing.localPath ?? '') === path.resolve(dir)
  )
}

async function takeInBackupFolder(id: string, dir: string, existing: WallpaperMeta | undefined, dropped: Set<string>, changes: ScanChanges, result: ScanResult) {
  if (existing?.source === 'workshop' || existing?.source === 'local') {
    // without files at its own place the backups were moved here
    const isLinked = existing.backedUp && !dropped.has(id) && (await hasBackupFiles(resolveBackupDir(existing)))
    if (isLinked || existing.downloading || (await isOwnFolderOf(existing, dir))) {
      result.skipped++
    } else {
      // outdated is still a backup
      changes.patches.push({ id, patch: { backedUp: true, backupDir: dir } })
      result.linked++
    }
    return
  }
  if (!dropped.has(id) && isCurrentBackupEntry(existing, dir)) {
    result.skipped++
    return
  }
  changes.upserts.push(await buildBackupMeta(id, dir, existing))
  result.imported++
}

export async function scanBackupFolder(): Promise<ScanResult> {
  const result: ScanResult = {
    imported: 0,
    skipped: 0,
    linked: 0,
    removed: 0,
    unlinked: 0,
    previewsFixed: 0,
    corrupted: []
  }
  const backupPath = getConfiguredBackupPath()
  const wallpapers = new Map(library.getAllWallpapers().map((w) => [w.id, w]))
  if (!backupPath || !(await isDir(backupPath))) {
    const previewPatches = await previewRepairs([...wallpapers.values()])
    library.applyWallpaperChanges({ patches: [...previewPatches, ...(await library.sizeRepairs([...wallpapers.values()]))] })
    result.previewsFixed = previewPatches.length
    return result
  }

  await recoverInterruptedCopies(backupPath)

  const folderIds = (await fs.promises.readdir(backupPath, { withFileTypes: true }))
    // dot folders are staging copies of an in-progress backup
    .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
    .map((e) => e.name)

  const problemOf = cachedProblems()
  const changes: ScanChanges = { upserts: [], patches: [], deletes: [] }
  await dropBrokenBackups(wallpapers, problemOf, changes, result)
  const dropped = new Set([...changes.deletes, ...changes.patches.map((p) => p.id)])

  await forEachLimit(folderIds, SCAN_CONCURRENCY, async (id) => {
    const dir = path.join(backupPath, id)
    const problem = await problemOf(dir)
    if (problem) {
      console.warn(`[Backup] Skipping corrupted backup ${dir}: ${problem}`)
      result.corrupted.push(id)
      return
    }
    await takeInBackupFolder(id, dir, wallpapers.get(id), dropped, changes, result)
  })

  const { upserts, patches, deletes } = changes
  const reimported = new Set(upserts.map((m) => m.id))
  const deleted = new Set(deletes)
  const untouched = [...wallpapers.values()].filter((w) => !reimported.has(w.id) && !deleted.has(w.id))
  const previewPatches = await previewRepairs(untouched)
  patches.push(...previewPatches)
  result.previewsFixed = previewPatches.length
  patches.push(...(await library.sizeRepairs(untouched)))

  library.applyWallpaperChanges({
    upserts,
    patches,
    deletes: deletes.filter((id) => !reimported.has(id))
  })
  result.removed -= deletes.filter((id) => reimported.has(id)).length
  result.corrupted.sort()
  return result
}


const outdatedCheckedAt = new Map<string, string>()

export async function checkOutdatedBackups(): Promise<boolean> {
  const candidates = library
    .getAllWallpapers()
    .filter((w) => w.source === 'workshop' && w.backedUp && !w.downloading && w.localPath)
  const patches: WallpaperPatch[] = []

  await forEachLimit(candidates, SCAN_CONCURRENCY, async (w) => {
    const dir = resolveBackupDir(w)
    if (!dir) return
    let key: string
    try {
      const stat = await fs.promises.stat(w.localPath!)
      key = `${w.updatedAt}|${dir}|${stat.mtimeMs}`
    } catch {
      return
    }
    if (outdatedCheckedAt.get(w.id) === key) return
    let outdated: boolean
    try {
      outdated = !(await sameFileList(w.localPath!, dir))
    } catch {
      // backup drive not mounted, or the folder is being replaced right now
      return
    }
    outdatedCheckedAt.set(w.id, key)
    if (!!w.backupOutdated !== outdated) patches.push({ id: w.id, patch: { backupOutdated: outdated } })
  })

  if (patches.length > 0) library.applyWallpaperChanges({ patches })
  return patches.length > 0
}
