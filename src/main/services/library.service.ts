import type { WallpaperMeta, LibraryFilters } from '@shared/types'
import { getExtraLibraryRoots, getWorkshopPath } from '../utils/paths'
import { isWorkshopId, localIdsByPath, localWallpaperId } from '../utils/localLibrary'
import * as path from 'path'
import * as fs from 'fs'
import { normalizeWallpaperFlags } from '@shared/engineFlags'
import { matchingWallpapers } from '@shared/libraryFilter'
import { cachedCodec, cachedDuration } from '../utils/videoDurationCache'
import { getWallpaper, store } from './library-store'
import { getDirSizeAsync } from './library-disk'
import { queueHdrCheck, recheckHdr } from './library-backfill'
import { upsertWallpaper } from './library-records'
import {
  buildIncompleteMeta,
  buildMeta,
  detailsOfFiles,
  localMeta,
  readProjectJson,
  safeGetWorkshopDetails
} from './library-meta'

export function initLibrary(): void {
  console.log('[Library] Store initialized at', store.path)
  repairStoredWallpapers()
}

function repairStoredWallpapers(): void {
  const wallpapers = store.get('wallpapers')
  let changed = false
  for (const wallpaper of Object.values(wallpapers)) {
    if (!wallpaper.subscribed && (wallpaper.downloading || wallpaper.downloadFailed)) {
      wallpaper.downloading = false
      wallpaper.downloadFailed = false
      changed = true
    }
    if (typeof wallpaper.title !== 'string' || !Array.isArray(wallpaper.tags)) {
      wallpaper.title = String(wallpaper.title ?? wallpaper.id)
      wallpaper.tags = Array.isArray(wallpaper.tags) ? wallpaper.tags : []
      changed = true
    }
    const flags = wallpaper.engineFlags
    const kept = flags && normalizeWallpaperFlags(flags)
    if (flags && (!kept || Object.keys(kept).length !== Object.keys(flags).length)) {
      wallpaper.engineFlags = kept
      changed = true
    }
  }
  if (changed) store.set('wallpapers', wallpapers)
}

export function getAllWallpapers(filters?: LibraryFilters): WallpaperMeta[] {
  const sortBy = filters?.sortBy ?? 'updatedAt'
  const dir = filters?.sortDir === 'asc' ? 1 : -1

  const results = matchingWallpapers(Object.values(store.get('wallpapers')), filters).sort((a, b) => {
    switch (sortBy) {
      case 'title':
        return dir * a.title.localeCompare(b.title)
      case 'createdAt':
        return dir * (a.createdAt - b.createdAt)
      case 'updatedAt':
        return dir * (a.updatedAt - b.updatedAt)
      case 'lastApplied':
        return dir * ((a.lastAppliedAt ?? 0) - (b.lastAppliedAt ?? 0))
      case 'appliedCount':
        return dir * (a.appliedCount - b.appliedCount)
      case 'fileSize':
        return dir * ((a.fileSize ?? 0) - (b.fileSize ?? 0))
      case 'duration': {
        const lengthA = cachedDuration(a.id)
        const lengthB = cachedDuration(b.id)
        if (lengthA === undefined || lengthB === undefined) return lengthA === lengthB ? 0 : lengthA === undefined ? 1 : -1
        return dir * (lengthA - lengthB)
      }
      default:
        return dir * (a.updatedAt - b.updatedAt)
    }
  })

  return results.map((w) => (w.type === 'video' ? { ...w, videoCodec: cachedCodec(w.id) } : w))
}

export function resetAllCompat(): number {
  const wallpapers = store.get('wallpapers')
  let reset = 0
  for (const wallpaper of Object.values(wallpapers)) {
    const compat = wallpaper.compat
    if (!compat || (!compat.freshLaunch && !compat.hotswapCrash && !compat.runtimeCrashes && !compat.lastCrash)) continue
    wallpaper.compat = compat.note ? { note: compat.note } : undefined
    reset++
  }
  if (reset > 0) store.set('wallpapers', wallpapers)
  return reset
}

export function resetAllFpsOverrides(): { count: number } {
  const wallpapers = store.get('wallpapers')
  let count = 0
  for (const id of Object.keys(wallpapers)) {
    if (wallpapers[id].fpsOverride !== undefined) {
      delete wallpapers[id].fpsOverride
      count++
    }
  }
  store.set('wallpapers', wallpapers)
  return { count }
}

export function getDistinctTags(): string[] {
  const all = Object.values(store.get('wallpapers'))
  const set = new Set<string>()
  for (const w of all) {
    for (const t of w.tags) set.add(t)
  }
  return [...set].sort()
}

export async function importWallpaperById(workshopId: string): Promise<WallpaperMeta | null> {
  const localPath = path.join(getWorkshopPath(), workshopId)
  if (!fs.existsSync(localPath)) return null

  const details = await detailsOfFiles(workshopId, (await safeGetWorkshopDetails([workshopId])).get(workshopId))
  const pj = readProjectJson(localPath)
  const fileSize = pj ? await getDirSizeAsync(localPath) : 0
  // read after the waits, so a change made meanwhile is not written over
  const existing = getWallpaper(workshopId) ?? undefined
  if (!pj) {
    if (!isWorkshopId(workshopId)) return null
    const meta = await buildIncompleteMeta(workshopId, localPath, existing, details)
    upsertWallpaper(meta)
    return meta
  }

  const meta = buildMeta(workshopId, localPath, pj, fileSize, existing, details)
  upsertWallpaper(meta)
  // a preset waiting on this item as its dependency can be decided now
  recheckHdr()
  return meta
}

// besideWorkshop: the editor's copy of a published wallpaper still carries its workshop id; it gets its folder name
// when the Workshop entry holds that id, other copies (backups) stay hidden behind the Workshop entry
export async function importLocalWallpaper(localPath: string, { besideWorkshop = false } = {}): Promise<WallpaperMeta | null> {
  let id = localIdsByPath(store.get('wallpapers')).get(localPath) ?? (await localWallpaperId(localPath))
  if (!id) return null
  let existing = getWallpaper(id) ?? undefined
  if (existing && existing.source !== 'local' && besideWorkshop) {
    id = path.basename(localPath)
    existing = getWallpaper(id) ?? undefined
  }
  if (existing && existing.source !== 'local') return null
  if (existing?.localPath && existing.localPath !== localPath && fs.existsSync(path.join(existing.localPath, 'project.json'))) {
    const roots = getExtraLibraryRoots()
    const rank = (p: string): number => roots.indexOf(path.dirname(path.resolve(p)))
    if (rank(existing.localPath) !== -1 && rank(existing.localPath) <= rank(localPath)) return null
  }

  const details = (await safeGetWorkshopDetails([id])).get(id)
  const pj = readProjectJson(localPath)
  if (!pj) return null
  const fileSize = await getDirSizeAsync(localPath, true)
  // read after the waits too: it can have been changed, moved or deleted meanwhile, or taken in from this folder by the watcher
  const live = getWallpaper(id) ?? undefined
  const isStillThis = live?.source === 'local' && (live.localPath === localPath || live.localPath === existing?.localPath)
  if (live ? !isStillThis : existing) return null
  const meta = localMeta(id, localPath, pj, fileSize, live, details)
  upsertWallpaper(meta)
  queueHdrCheck()
  return meta
}

export {
  applyWallpaperChanges,
  countApplied,
  deleteWallpaper,
  dropWallpaper,
  probeMissingDurations,
  refreshVideoProbe,
  updateWallpaper,
  upsertWallpaper
} from './library-records'
export { deriveRatingFromTags, normalizeRating, normalizeType, readProjectJson, stricterRating } from './library-meta'
export { getWallpaper } from './library-store'
export { getAllFolders, createFolder, renameFolder, deleteFolder, deleteFolders, addItemsToFolder, removeItemsFromFolder, cleanupFolders, importWEConfig } from './library-folders'
export { checkUnavailableWallpapers } from './library-unavailable'
export { backfillResolutions, queueHdrCheck } from './library-backfill'
export { getDirSizeAsync, sizeRepairs } from './library-disk'
export { scanLibrary } from './library-scan'
