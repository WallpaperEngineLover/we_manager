import * as fs from 'fs'
import * as path from 'path'
import type { WallpaperMeta } from '@shared/types'
import { resolutionsFromTags } from '@shared/resolutions'
import { findLocalWallpapers, isWorkshopId, localIdsByPath } from '../utils/localLibrary'
import { getExtraLibraryRoots, getWorkshopPath, isListedLibrary } from '../utils/paths'
import { forEachLimit } from '../utils/concurrency'
import { exists, findIgnoringCase, isDir, isGone, looksUnmounted, samePlace } from '../utils/fsutil'
import { readProjectJson, type ProjectJson } from '../utils/projectJson'
import { pruneDurations } from '../utils/videoDurationCache'
import { isInLockedWorkshop, isWorkshopLocked, removeDirUnlessLocked } from '../utils/workshopLockState'
import { getSteamIdentity } from './config.service'
import { backupHoldsEverything, getDirSizeAsync, sizeRepairs } from './library-disk'
import { cleanupFolders } from './library-folders'
import { queueHdrCheck } from './library-backfill'
import { sameTags, store } from './library-store'
import { applyWallpaperChanges, dropThumbnail, recheckDuration } from './library-records'
import {
  buildIncompleteMeta,
  buildLocalMeta,
  buildMeta,
  deriveRatingFromTags,
  detailsOfFiles,
  type ItemDetails,
  safeGetWorkshopDetails,
  stricterRating
} from './library-meta'
import { cleanupPlaylists } from './playlist.service'
import { downloadItem, getSubscribedItems, isItemStuckNeverDownloaded, isSteamRunning } from './steam.service'
import type { WorkshopDetails } from './workshop.service'

type WallpaperMap = Record<string, WallpaperMeta>

const PROJECT_READS = 4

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
  /** the last item is gone, or this is a mount point without its drive */
  empty: boolean
  ids: string[]
}

interface Subscriptions {
  ids: Set<string>
  known: boolean
}

interface ScanFindings {
  incomplete: { id: string; localPath: string }[]
  toRebuild: { id: string; localPath: string; pj: ProjectJson }[]
  cacheHits: string[]
}

type LocalFolders = Awaited<ReturnType<typeof findLocalWallpapers>>['found']

async function readWorkshopFolder(): Promise<WorkshopFolder> {
  const workshopPath = getWorkshopPath()
  // unmounted drive must not empty the library
  const mounted = !(await looksUnmounted(workshopPath))
  const ids: string[] = []
  if (!mounted) return { workshopPath, mounted, empty: await isDir(workshopPath), ids }
  for (const e of await fs.promises.readdir(workshopPath, { withFileTypes: true })) {
    // dot folders are copies moved aside during a repair
    if (e.name.startsWith('.')) continue
    if (e.isDirectory() || (e.isSymbolicLink() && (await isDir(path.join(workshopPath, e.name))))) ids.push(e.name)
  }
  return { workshopPath, mounted, empty: false, ids }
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
    if ((w?.source !== 'backup' && w?.source !== 'workshop') || !w.backedUp || !w.backupDir) continue
    if (await samePlace(w.backupDir, dir).catch(() => true)) continue
    if (isInLockedWorkshop(dir)) continue
    backupComplete.set(id, await backupHoldsEverything(id, dir, w.backupDir))
  }
  return backupComplete
}

async function backupEntryOf(w: WallpaperMeta, filesGone: boolean): Promise<WallpaperMeta | null> {
  const backupDir = w.backedUp ? w.backupDir : undefined
  if (!backupDir) return null
  // a backup on an unplugged drive is only not to be seen right now
  if (!(await exists(path.join(backupDir, 'project.json'))) && !(filesGone && (await looksUnmounted(path.dirname(backupDir))))) return null
  const preview = await findIgnoringCase(backupDir, (await readProjectJson(backupDir))?.preview)
  return {
    ...w,
    source: 'backup',
    localPath: backupDir,
    previewLocal: preview ?? w.previewLocal,
    subscribed: false,
    downloading: false,
    downloadFailed: false
  }
}

async function settleUnsubscribed(
  wallpapers: WallpaperMap,
  folder: WorkshopFolder,
  onDisk: Set<string>,
  subscriptions: Subscriptions,
  tally: ScanTally
): Promise<void> {
  for (const [id, w] of Object.entries(wallpapers)) {
    if (w.source !== 'workshop' || subscriptions.ids.has(id)) continue
    const missing = folder.mounted && !onDisk.has(id)
    if (!missing && !subscriptions.known && !folder.empty) continue
    const backup = await backupEntryOf(w, missing)
    if (backup) {
      wallpapers[id] = backup
      tally.resynced = true
    } else if (missing) {
      delete wallpapers[id]
      tally.removed++
    } else if (w.subscribed && subscriptions.known) {
      wallpapers[id] = { ...w, subscribed: false }
      tally.resynced = true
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
    if (w?.source !== 'backup' || !w.backedUp || !w.backupDir) continue
    if (!backupComplete.get(id)) continue
    if (isInLockedWorkshop(dir)) continue
    if (subscribedNow === undefined) {
      subscribedNow = await getSubscribedItems().then((ids) => new Set(ids)).catch(() => null)
    }
    if (!subscribedNow || subscribedNow.has(id) || (await samePlace(w.backupDir, dir).catch(() => true))) continue
    backedUpLeftovers.add(id)
    try {
      if (await removeDirUnlessLocked(dir)) console.log(`[Library] Removed ${dir}, ${id} is unsubscribed and backed up`)
    } catch (err) {
      console.warn(`[Library] Could not remove ${dir}:`, err)
    }
  }
  return backedUpLeftovers
}

function hasCompleteEntry(existing: WallpaperMeta | undefined, localPath: string, previewExists: boolean): boolean {
  return (
    existing?.localPath === localPath &&
    !existing.downloading &&
    !existing.downloadFailed &&
    previewExists &&
    existing?.contentRating !== undefined &&
    existing?.fileSize !== undefined
  )
}

async function parseWorkshopFolders(
  wallpapers: WallpaperMap,
  folder: WorkshopFolder,
  leftovers: Set<string>,
  backedUpLeftovers: Set<string>,
  tally: ScanTally
): Promise<ScanFindings> {
  const found: ScanFindings = { incomplete: [], toRebuild: [], cacheHits: [] }
  const ids = folder.ids.filter((id) => !backedUpLeftovers.has(id) && !(leftovers.has(id) && wallpapers[id]?.source === 'backup'))
  const projects = new Map<string, ProjectJson | null>()
  const withPreview = new Set<string>()
  await forEachLimit(ids, PROJECT_READS, async (id) => {
    const dir = path.join(folder.workshopPath, id)
    const pj = await readProjectJson(dir)
    projects.set(id, pj)
    const preview = wallpapers[id]?.previewLocal
    // without a picture to find there is none to wait for, and it would be taken in anew every time
    if (preview === undefined ? !(await findIgnoringCase(dir, pj?.preview)) : await exists(preview)) withPreview.add(id)
  })

  for (const id of ids) {
    const localPath = path.join(folder.workshopPath, id)
    const pj = projects.get(id)
    if (!pj) {
      if (!leftovers.has(id) && isWorkshopId(id)) found.incomplete.push({ id, localPath })
    } else if (hasCompleteEntry(wallpapers[id], localPath, withPreview.has(id))) {
      found.cacheHits.push(id)
      tally.skipped++
    } else {
      found.toRebuild.push({ id, localPath, pj })
    }
  }
  return found
}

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
  // the id a folder was imported under first: an editor copy keeps its own beside the Workshop entry of its workshop id
  const { found, mounted } = await findLocalWallpapers(roots, localIdsByPath(wallpapers))
  const claimed = new Set([...onDisk, ...subscribedIds])
  for (const w of Object.values(wallpapers)) {
    if (w.source !== 'local') claimed.add(w.id)
  }
  const localFound = found.filter((f) => !claimed.has(f.id))
  const localIds = new Set(localFound.map((f) => f.id))
  const foundPaths = new Set(found.map((f) => f.localPath))
  for (const [id, w] of Object.entries(wallpapers)) {
    if (w.source !== 'local' || localIds.has(id) || claimed.has(id)) continue
    const root = path.dirname(path.resolve(w.localPath ?? ''))
    if (roots.includes(root) ? !mounted.includes(root) : isListedLibrary(root)) continue
    // its project.json is damaged or cannot be read right now
    if (roots.includes(root) && !foundPaths.has(w.localPath!) && !(await isGone(path.join(w.localPath!, 'project.json')))) continue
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
  tally: ScanTally
): Promise<void> {
  for (const { id, localPath } of incomplete) {
    const existing = wallpapers[id]
    // the copy in the library or the backup plays on until the Workshop one is there
    if (existing && existing.source !== 'workshop') continue
    const meta = await buildIncompleteMeta(id, localPath, existing, details.get(id))
    if (!existing) {
      wallpapers[id] = meta
      tally.imported++
      continue
    }
    tally.skipped++
    if (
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
    }
  }
}

async function mergeRebuilt(
  wallpapers: WallpaperMap,
  toRebuild: ScanFindings['toRebuild'],
  details: Map<string, WorkshopDetails>,
  tally: ScanTally
): Promise<void> {
  const sizes = new Map<string, number>()
  const current = new Map<string, ItemDetails | undefined>()
  await forEachLimit(toRebuild, PROJECT_READS, async ({ id, localPath }) => {
    sizes.set(id, await getDirSizeAsync(localPath))
    current.set(id, await detailsOfFiles(id, details.get(id)))
  })
  for (const { id, localPath, pj } of toRebuild) {
    wallpapers[id] = buildMeta(id, localPath, pj, sizes.get(id) ?? 0, wallpapers[id], current.get(id))
    tally.rebuilt.push(id)
    tally.imported++
  }
}

async function mergeLocal(
  wallpapers: WallpaperMap,
  localToBuild: LocalFolders,
  details: Map<string, WorkshopDetails>,
  tally: ScanTally
): Promise<void> {
  const built = new Map<string, WallpaperMeta | null>()
  await forEachLimit(localToBuild, PROJECT_READS, async ({ id, localPath }) => {
    built.set(id, await buildLocalMeta(id, localPath, wallpapers[id], details.get(id)))
  })
  for (const [id, meta] of built) {
    if (!meta) continue
    wallpapers[id] = meta
    tally.imported++
  }
}

// the author changed something, re-read project.json so a corrected rating sticks
async function rebuiltFromProject(
  id: string,
  current: WallpaperMeta,
  details: ItemDetails | undefined
): Promise<WallpaperMeta | null> {
  const localPath = current.localPath
  if (details?.timeUpdated === undefined || current.updatedAt === details.timeUpdated * 1000 || !localPath) return null
  const pj = await readProjectJson(localPath)
  if (!pj) return null
  return buildMeta(id, localPath, pj, await getDirSizeAsync(localPath), current, details)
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
  details: ItemDetails | undefined,
  inSubscriptions: boolean
): Partial<WallpaperMeta> {
  const live = details?.tags
  const seconds = details?.timeUpdated
  const patch: Partial<WallpaperMeta> = ratingPatch(current, live)
  if (seconds !== undefined && current.updatedAt !== seconds * 1000) patch.updatedAt = seconds * 1000
  if (!current.authorSteamId && details?.authorSteamId) patch.authorSteamId = details.authorSteamId
  if (inSubscriptions && current.source === 'workshop' && !current.subscribed) patch.subscribed = true
  if (live) {
    const resolutions = resolutionsFromTags(live)
    if (!sameTags(current.resolutions, resolutions)) patch.resolutions = resolutions
  }
  return patch
}

async function mergeCacheHits(
  wallpapers: WallpaperMap,
  cacheHits: string[],
  details: Map<string, WorkshopDetails>,
  subscriptions: Subscriptions,
  tally: ScanTally
): Promise<void> {
  for (const id of cacheHits) {
    const current = wallpapers[id]
    const known = details.get(id)
    const isNewer = known?.timeUpdated !== undefined && current.updatedAt !== known.timeUpdated * 1000
    const live = isNewer ? await detailsOfFiles(id, known) : known

    const rebuilt = await rebuiltFromProject(id, current, live)
    if (rebuilt) {
      wallpapers[id] = rebuilt
      tally.rebuilt.push(id)
      tally.resynced = true
      continue
    }

    const patch = cachePatch(current, live, subscriptions.known && subscriptions.ids.has(id))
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

function changedKeys(before: WallpaperMeta, after: WallpaperMeta): Partial<WallpaperMeta> {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)] as (keyof WallpaperMeta)[])
  return Object.fromEntries([...keys].filter((key) => before[key] !== after[key]).map((key) => [key, after[key]]))
}

// a scan waits for Steam and the disk, what the library got meanwhile (settings, play counts, imports, deletions) stays
function mergeIntoLibrary(start: WallpaperMap, scanned: WallpaperMap): WallpaperMap {
  const merged = { ...store.get('wallpapers') }
  for (const id of new Set([...Object.keys(start), ...Object.keys(scanned)])) {
    const before = start[id]
    const after = scanned[id]
    const live = merged[id]
    if (before === after) continue
    if (live === before) {
      if (after) merged[id] = after
      else delete merged[id]
    } else if (before && after && live && live.localPath === before.localPath) {
      // one that moved meanwhile was looked for in its old folder
      merged[id] = { ...live, ...changedKeys(before, after) }
    }
  }
  return merged
}

function finishScan(start: WallpaperMap, scanned: WallpaperMap, tally: ScanTally): void {
  const wallpapers = mergeIntoLibrary(start, scanned)
  for (const id of Object.keys(start)) if (!wallpapers[id]) dropThumbnail(start[id])
  if (tally.imported > 0 || tally.removed > 0 || tally.resynced) {
    store.set('wallpapers', wallpapers)
  }
  // an update replaces the video in place, which no watcher event announces
  for (const id of tally.rebuilt) {
    if (wallpapers[id]) recheckDuration(wallpapers[id])
  }

  void sizeRepairs(Object.values(wallpapers), true)
    .then((sizePatches) => {
      if (sizePatches.length > 0) applyWallpaperChanges({ patches: sizePatches })
    })
    .catch((err: unknown) => { console.warn('[Library] Size check failed:', err) })

  console.log(`[Library] Scan complete: ${tally.imported} imported, ${tally.skipped} skipped, ${tally.removed} removed`)

  cleanupFolders()
  const ids = new Set(Object.keys(wallpapers))
  cleanupPlaylists(ids)
  pruneDurations(ids)
  queueHdrCheck()
}

export async function scanLibrary(): Promise<{ imported: number; skipped: number; removed: number }> {
  const folder = await readWorkshopFolder()
  const subscriptions = await readSubscriptions()
  const leftovers = new Set(
    subscriptions.known
      ? folder.ids.filter((id) => !subscriptions.ids.has(id))
      : []
  )
  const onDisk = new Set(folder.ids)
  const backupComplete = await checkLeftoverBackups(leftovers, folder.workshopPath)

  const start = { ...store.get('wallpapers') }
  const wallpapers = { ...start }
  const tally: ScanTally = { imported: 0, skipped: 0, removed: 0, resynced: false, rebuilt: [] }

  await settleUnsubscribed(wallpapers, folder, onDisk, subscriptions, tally)
  const backedUpLeftovers = await removeBackedUpLeftovers(wallpapers, leftovers, backupComplete, folder.workshopPath)

  const found = await parseWorkshopFolders(wallpapers, folder, leftovers, backedUpLeftovers, tally)
  await addSubscribedWithoutFolder(found, subscriptions.ids, onDisk, folder.workshopPath)
  const localToBuild = await findLocalChanges(wallpapers, onDisk, subscriptions.ids, tally)

  const details = await safeGetWorkshopDetails([
    ...found.incomplete.map((i) => i.id),
    ...found.toRebuild.map((r) => r.id),
    ...found.cacheHits,
    ...localToBuild.map((f) => f.id)
  ])

  await mergeIncomplete(wallpapers, found.incomplete, details, tally)
  await mergeRebuilt(wallpapers, found.toRebuild, details, tally)
  await mergeLocal(wallpapers, localToBuild, details, tally)
  await mergeCacheHits(wallpapers, found.cacheHits, details, subscriptions, tally)
  unsubscribeLeftovers(wallpapers, leftovers, tally)
  finishScan(start, wallpapers, tally)

  return { imported: tally.imported, skipped: tally.skipped, removed: tally.removed }
}

