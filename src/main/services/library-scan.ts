import * as fs from 'fs'
import * as path from 'path'
import type { WallpaperMeta } from '@shared/types'
import { resolutionsFromTags } from '@shared/resolutions'
import { containedPath } from '../utils/contained'
import { findLocalWallpapers, localIdsByPath } from '../utils/localLibrary'
import { getExtraLibraryRoots, getWorkshopPath } from '../utils/paths'
import type { ProjectJson } from '../utils/projectJson'
import { pruneDurations } from '../utils/videoDurationCache'
import { isInLockedWorkshop, isWorkshopLocked, removeDirUnlessLocked } from '../utils/workshopLockState'
import { getSteamIdentity } from './config.service'
import { backupHoldsEverything, sizeRepairs } from './library-disk'
import { cleanupFolders } from './library-folders'
import { queueHdrCheck } from './library-backfill'
import { sameTags, store } from './library-store'
import { applyWallpaperChanges, recheckDuration } from './library-records'
import {
  buildIncompleteMeta,
  buildLocalMeta,
  buildMeta,
  deriveRatingFromTags,
  readProjectJson,
  safeGetWorkshopDetails,
  stricterRating
} from './library-meta'
import { cleanupPlaylists } from './playlist.service'
import { downloadItem, getSubscribedItems, isItemStuckNeverDownloaded, isSteamRunning } from './steam.service'
import type { WorkshopDetails } from './workshop.service'

type WallpaperMap = Record<string, WallpaperMeta>

interface ScanTally {
  imported: number
  skipped: number
  removed: number
  resynced: boolean
  rebuilt: string[]
}

interface WorkshopFolder {
  workshopPath: string
  mounted: boolean
  entries: fs.Dirent[]
}

interface Subscriptions {
  ids: Set<string>
  known: boolean
}

interface ScanFindings {
  incomplete: { id: string; localPath: string }[]
  toRebuild: { entry: fs.Dirent; localPath: string; pj: ProjectJson }[]
  cacheHits: string[]
}

type LocalFolders = Awaited<ReturnType<typeof findLocalWallpapers>>['found']

function readWorkshopFolder(): WorkshopFolder {
  const workshopPath = getWorkshopPath()
  // unmounted drive must not empty the library
  const mounted = fs.existsSync(workshopPath)
  // dot folders are copies moved aside during a repair
  const entries = mounted
    ? fs.readdirSync(workshopPath, { withFileTypes: true }).filter((e) => !e.name.startsWith('.'))
    : []
  return { workshopPath, mounted, entries }
}

async function readSubscriptions(): Promise<Subscriptions> {
  const ids = new Set<string>()
  let known = false
  if (isSteamRunning()) {
    try {
      for (const id of await getSubscribedItems()) ids.add(id)
      // an empty answer is what Steam gives before it has synced, it must not read as "unsubscribed from everything",
      // and as Spacewar the list is not Wallpaper Engine's
      known = ids.size > 0 && getSteamIdentity() === 'wallpaper-engine'
    } catch {
      // unknown, keep every folder
    }
  }
  return { ids, known }
}

// hashing both folders can take minutes, so it happens before the library is read for this scan
async function checkLeftoverBackups(leftovers: Set<string>, workshopPath: string): Promise<Map<string, boolean>> {
  const backupComplete = new Map<string, boolean>()
  const stored = store.get('wallpapers')
  for (const id of leftovers) {
    const w = stored[id]
    const dir = path.join(workshopPath, id)
    if ((w?.source !== 'backup' && w?.source !== 'workshop') || !w.backedUp || !w.backupDir || path.resolve(w.backupDir) === path.resolve(dir)) continue
    if (isInLockedWorkshop(dir)) continue
    backupComplete.set(id, await backupHoldsEverything(id, dir, w.backupDir))
  }
  return backupComplete
}

function moveUnsubscribedToBackup(wallpapers: WallpaperMap, subscribedIds: Set<string>, tally: ScanTally): void {
  for (const [id, w] of Object.entries(wallpapers)) {
    if (w.source !== 'workshop' || subscribedIds.has(id)) continue
    const backupDir = w.backedUp ? w.backupDir : undefined
    if (backupDir && fs.existsSync(path.join(backupDir, 'project.json'))) {
      const pj = readProjectJson(backupDir)
      const preview = containedPath(backupDir, pj?.preview)
      wallpapers[id] = {
        ...w,
        source: 'backup',
        localPath: backupDir,
        previewLocal: preview && fs.existsSync(preview) ? preview : w.previewLocal,
        subscribed: false,
        downloading: false,
        downloadFailed: false
      }
      tally.resynced = true
    } else if (w.subscribed) {
      wallpapers[id] = { ...w, subscribed: false }
      tally.resynced = true
    }
  }
}

// drop workshop items whose folder is gone, unless still subscribed (tracked below)
function dropMissingWorkshopItems(
  wallpapers: WallpaperMap,
  onDisk: Set<string>,
  subscribedIds: Set<string>,
  tally: ScanTally
): void {
  for (const id of Object.keys(wallpapers)) {
    if (wallpapers[id].source !== 'workshop') continue
    if (!onDisk.has(id) && !subscribedIds.has(id)) {
      delete wallpapers[id]
      tally.removed++
    }
  }
}

// Steam leaves the folder behind after an unsubscribe, the backup is the copy to keep
async function removeBackedUpLeftovers(
  wallpapers: WallpaperMap,
  leftovers: Set<string>,
  backupComplete: Map<string, boolean>,
  workshopPath: string
): Promise<Set<string>> {
  const backedUpLeftovers = new Set<string>()
  let subscribedNow: Set<string> | null | undefined
  for (const id of leftovers) {
    const w = wallpapers[id]
    const dir = path.join(workshopPath, id)
    if (w?.source !== 'backup' || !w.backedUp || !w.backupDir || path.resolve(w.backupDir) === path.resolve(dir)) continue
    if (!backupComplete.get(id)) continue
    if (isInLockedWorkshop(dir)) continue
    if (subscribedNow === undefined) {
      subscribedNow = await getSubscribedItems().then((ids) => new Set(ids)).catch(() => null)
    }
    if (!subscribedNow || subscribedNow.has(id)) continue
    backedUpLeftovers.add(id)
    try {
      if (await removeDirUnlessLocked(dir)) console.log(`[Library] Removed ${dir}, ${id} is unsubscribed and backed up`)
    } catch (err) {
      console.warn(`[Library] Could not remove ${dir}:`, err)
    }
  }
  return backedUpLeftovers
}

function hasCompleteEntry(existing: WallpaperMeta | undefined, localPath: string): boolean {
  return (
    existing?.localPath === localPath &&
    !existing.downloading &&
    existing.previewLocal !== undefined &&
    fs.existsSync(existing.previewLocal) &&
    existing?.contentRating !== undefined &&
    existing?.fileSize !== undefined
  )
}

function parseWorkshopFolders(
  wallpapers: WallpaperMap,
  folder: WorkshopFolder,
  leftovers: Set<string>,
  backedUpLeftovers: Set<string>,
  tally: ScanTally
): ScanFindings {
  const found: ScanFindings = { incomplete: [], toRebuild: [], cacheHits: [] }
  for (const entry of folder.entries) {
    if (!entry.isDirectory() || backedUpLeftovers.has(entry.name)) continue
    if (leftovers.has(entry.name) && wallpapers[entry.name]?.source === 'backup') continue

    const localPath = path.join(folder.workshopPath, entry.name)
    const pj = readProjectJson(localPath)

    if (!pj) {
      if (!leftovers.has(entry.name)) found.incomplete.push({ id: entry.name, localPath })
      continue
    }

    if (hasCompleteEntry(wallpapers[entry.name], localPath)) {
      found.cacheHits.push(entry.name)
      tally.skipped++
      continue
    }

    found.toRebuild.push({ entry, localPath, pj })
  }
  return found
}

// subscribed items that never got a folder, see isItemStuckNeverDownloaded
async function addSubscribedWithoutFolder(
  found: ScanFindings,
  subscribedIds: Set<string>,
  onDisk: Set<string>,
  workshopPath: string
): Promise<void> {
  for (const id of subscribedIds) {
    if (onDisk.has(id)) continue
    if (!isWorkshopLocked() && isSteamRunning() && (await isItemStuckNeverDownloaded(BigInt(id)))) {
      await downloadItem(BigInt(id))
    }
    found.incomplete.push({ id, localPath: path.join(workshopPath, id) })
  }
}

async function findLocalChanges(
  wallpapers: WallpaperMap,
  onDisk: Set<string>,
  subscribedIds: Set<string>,
  tally: ScanTally
): Promise<LocalFolders> {
  const roots = getExtraLibraryRoots()
  const { found, mounted } = await findLocalWallpapers(roots)
  const claimed = new Set([...onDisk, ...subscribedIds])
  for (const w of Object.values(wallpapers)) {
    if (w.source !== 'local') claimed.add(w.id)
  }
  const idAt = localIdsByPath(wallpapers)
  const localFound = found.filter((f) => !claimed.has(f.id)).map((f) => ({ ...f, id: idAt.get(f.localPath) ?? f.id }))
  const localIds = new Set(localFound.map((f) => f.id))
  for (const [id, w] of Object.entries(wallpapers)) {
    if (w.source !== 'local' || localIds.has(id) || claimed.has(id)) continue
    const root = path.dirname(path.resolve(w.localPath ?? ''))
    if (roots.includes(root) && !mounted.includes(root)) continue
    delete wallpapers[id]
    tally.removed++
  }
  const localToBuild = localFound.filter((f) => {
    const existing = wallpapers[f.id]
    return !(existing?.source === 'local' && existing.localPath === f.localPath && existing.fileSize !== undefined)
  })
  tally.skipped += localFound.length - localToBuild.length
  return localToBuild
}

async function mergeIncomplete(
  wallpapers: WallpaperMap,
  incomplete: ScanFindings['incomplete'],
  details: Map<string, WorkshopDetails>,
  authors: Map<string, string>,
  tally: ScanTally
): Promise<void> {
  for (const { id, localPath } of incomplete) {
    const existing = wallpapers[id]
    const meta = await buildIncompleteMeta(id, localPath, existing, details.get(id)?.tags, authors.get(id))
    if (!existing) {
      wallpapers[id] = meta
      tally.imported++
    } else if (
      existing.downloading !== meta.downloading ||
      existing.downloadFailed !== meta.downloadFailed ||
      existing.type !== meta.type ||
      existing.contentRating !== meta.contentRating ||
      existing.authorSteamId !== meta.authorSteamId ||
      !sameTags(existing.resolutions, meta.resolutions)
    ) {
      wallpapers[id] = {
        ...existing,
        downloading: meta.downloading,
        downloadFailed: meta.downloadFailed,
        type: meta.type,
        contentRating: meta.contentRating,
        tags: meta.tags,
        resolutions: meta.resolutions,
        authorSteamId: meta.authorSteamId
      }
      tally.resynced = true
      tally.skipped++
    } else {
      tally.skipped++
    }
  }
}

function mergeRebuilt(
  wallpapers: WallpaperMap,
  toRebuild: ScanFindings['toRebuild'],
  details: Map<string, WorkshopDetails>,
  authors: Map<string, string>,
  tally: ScanTally
): void {
  for (const { entry, localPath, pj } of toRebuild) {
    wallpapers[entry.name] = buildMeta(
      entry.name,
      localPath,
      pj,
      wallpapers[entry.name] ?? undefined,
      details.get(entry.name)?.timeUpdated,
      authors.get(entry.name),
      details.get(entry.name)?.tags
    )
    tally.rebuilt.push(entry.name)
    tally.imported++
  }
}

async function mergeLocal(
  wallpapers: WallpaperMap,
  localToBuild: LocalFolders,
  details: Map<string, WorkshopDetails>,
  tally: ScanTally
): Promise<void> {
  for (const { id, localPath } of localToBuild) {
    const meta = await buildLocalMeta(id, localPath, wallpapers[id], details.get(id))
    if (!meta) continue
    wallpapers[id] = meta
    tally.imported++
  }
}

// the author changed something, re-read project.json so a corrected rating sticks
function rebuiltFromProject(
  id: string,
  current: WallpaperMeta,
  seconds: number | undefined,
  authorId: string | undefined,
  live: string[] | undefined
): WallpaperMeta | null {
  const localPath = current.localPath
  if (seconds === undefined || current.updatedAt === seconds * 1000 || !localPath) return null
  const pj = readProjectJson(localPath)
  if (!pj) return null
  return buildMeta(id, localPath, pj, current, seconds, authorId ?? current.authorSteamId, live)
}

// only tighten, a failed tag fetch must not lower a rating
function ratingPatch(current: WallpaperMeta, live: string[] | undefined): Partial<WallpaperMeta> {
  const liveRating = live ? deriveRatingFromTags(live) : undefined
  if (!liveRating) return {}
  const stricter = stricterRating(current.contentRating ?? 'uncategorized', liveRating)
  return stricter !== current.contentRating ? { contentRating: stricter } : {}
}

function cachePatch(
  current: WallpaperMeta,
  seconds: number | undefined,
  authorId: string | undefined,
  live: string[] | undefined,
  inSubscriptions: boolean
): Partial<WallpaperMeta> {
  const patch: Partial<WallpaperMeta> = ratingPatch(current, live)
  if (seconds !== undefined && current.updatedAt !== seconds * 1000) patch.updatedAt = seconds * 1000
  if (authorId && current.authorSteamId !== authorId) patch.authorSteamId = authorId
  if (inSubscriptions && current.source === 'workshop' && !current.subscribed) patch.subscribed = true
  if (live) {
    const resolutions = resolutionsFromTags(live)
    if (!sameTags(current.resolutions, resolutions)) patch.resolutions = resolutions
  }
  return patch
}

function mergeCacheHits(
  wallpapers: WallpaperMap,
  cacheHits: string[],
  details: Map<string, WorkshopDetails>,
  authors: Map<string, string>,
  subscriptions: Subscriptions,
  tally: ScanTally
): void {
  for (const id of cacheHits) {
    const current = wallpapers[id]
    const seconds = details.get(id)?.timeUpdated
    const authorId = authors.get(id)
    const live = details.get(id)?.tags

    const rebuilt = rebuiltFromProject(id, current, seconds, authorId, live)
    if (rebuilt) {
      wallpapers[id] = rebuilt
      tally.rebuilt.push(id)
      tally.resynced = true
      continue
    }

    const patch = cachePatch(current, seconds, authorId, live, subscriptions.known && subscriptions.ids.has(id))
    if (Object.keys(patch).length > 0) {
      wallpapers[id] = { ...current, ...patch }
      tally.resynced = true
    }
  }
}

function unsubscribeLeftovers(wallpapers: WallpaperMap, leftovers: Set<string>, tally: ScanTally): void {
  for (const id of leftovers) {
    const w = wallpapers[id]
    if (w?.source === 'workshop' && w.subscribed) {
      wallpapers[id] = { ...w, subscribed: false }
      tally.resynced = true
    }
  }
}

function finishScan(wallpapers: WallpaperMap, tally: ScanTally): void {
  if (tally.imported > 0 || tally.removed > 0 || tally.resynced) {
    store.set('wallpapers', wallpapers)
  }
  // an update replaces the video in place, which no watcher event announces
  for (const id of tally.rebuilt) recheckDuration(wallpapers[id])

  void sizeRepairs(Object.values(wallpapers), true)
    .then((sizePatches) => {
      if (sizePatches.length > 0) applyWallpaperChanges({ patches: sizePatches })
    })
    .catch((err: unknown) => { console.warn('[Library] Size check failed:', err) })

  console.log(`[Library] Scan complete: ${tally.imported} imported, ${tally.skipped} skipped, ${tally.removed} removed`)

  cleanupFolders()
  cleanupPlaylists(new Set(Object.keys(wallpapers)))
  pruneDurations(new Set(Object.keys(store.get('wallpapers'))))
  queueHdrCheck()
}

export async function scanLibrary(): Promise<{ imported: number; skipped: number; removed: number }> {
  const folder = readWorkshopFolder()
  const subscriptions = await readSubscriptions()
  // folders Steam left behind after an unsubscribe
  const leftovers = new Set(
    subscriptions.known
      ? folder.entries.filter((e) => e.isDirectory() && !subscriptions.ids.has(e.name)).map((e) => e.name)
      : []
  )
  const onDisk = new Set(folder.entries.filter((e) => e.isDirectory()).map((e) => e.name))
  const backupComplete = await checkLeftoverBackups(leftovers, folder.workshopPath)

  const wallpapers = { ...store.get('wallpapers') }
  const tally: ScanTally = { imported: 0, skipped: 0, removed: 0, resynced: false, rebuilt: [] }

  if (subscriptions.known) moveUnsubscribedToBackup(wallpapers, subscriptions.ids, tally)
  if (folder.mounted) dropMissingWorkshopItems(wallpapers, onDisk, subscriptions.ids, tally)
  const backedUpLeftovers = await removeBackedUpLeftovers(wallpapers, leftovers, backupComplete, folder.workshopPath)

  const found = parseWorkshopFolders(wallpapers, folder, leftovers, backedUpLeftovers, tally)
  await addSubscribedWithoutFolder(found, subscriptions.ids, onDisk, folder.workshopPath)
  const localToBuild = await findLocalChanges(wallpapers, onDisk, subscriptions.ids, tally)

  const details = await safeGetWorkshopDetails([
    ...found.incomplete.map((i) => i.id),
    ...found.toRebuild.map(({ entry }) => entry.name),
    ...found.cacheHits,
    ...localToBuild.map((f) => f.id).filter((id) => /^\d+$/.test(id))
  ])
  const authors = new Map<string, string>()
  for (const [id, d] of details) {
    if (!wallpapers[id]?.authorSteamId) authors.set(id, d.authorSteamId)
  }

  await mergeIncomplete(wallpapers, found.incomplete, details, authors, tally)
  mergeRebuilt(wallpapers, found.toRebuild, details, authors, tally)
  await mergeLocal(wallpapers, localToBuild, details, tally)
  mergeCacheHits(wallpapers, found.cacheHits, details, authors, subscriptions, tally)
  unsubscribeLeftovers(wallpapers, leftovers, tally)
  finishScan(wallpapers, tally)

  return { imported: tally.imported, skipped: tally.skipped, removed: tally.removed }
}

