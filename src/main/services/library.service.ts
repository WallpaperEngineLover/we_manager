import type { WallpaperMeta, LibraryFilters } from '@shared/types'
import { getExtraLibraryRoots, getWorkshopPath } from '../utils/paths'
import { localIdsByPath, localWallpaperId } from '../utils/localLibrary'
import * as path from 'path'
import * as fs from 'fs'
import { normalizeWallpaperFlags } from '@shared/engineFlags'
import { cachedCodec, cachedDuration } from '../utils/videoDurationCache'
import { getWallpaper, store } from './library-store'
import { hdrUndecided, queueHdrCheck } from './library-backfill'
import { upsertWallpaper } from './library-records'
import {
  buildIncompleteMeta,
  buildLocalMeta,
  buildMeta,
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
  const all = Object.values(store.get('wallpapers'))

  let results = all

  if (filters?.type) {
    results = results.filter((w) => w.type === filters.type)
  }
  if (filters?.searchText) {
    const q = filters.searchText.toLowerCase()
    results = results.filter(
      (w) => w.title.toLowerCase().includes(q) || w.description?.toLowerCase().includes(q)
    )
  }
  if (filters?.contentRating) {
    results = results.filter((w) => w.contentRating === filters.contentRating)
  }
  if (filters?.tags && filters.tags.length > 0) {
    results = results.filter((w) => filters.tags!.every((tag) => w.tags.includes(tag)))
  }
  if (filters?.categories && filters.categories.length > 0) {
    results = results.filter((w) => filters.categories!.some((cat) => w.categories.includes(cat)))
  }

  const sortBy = filters?.sortBy ?? 'updatedAt'
  const dir = filters?.sortDir === 'asc' ? 1 : -1

  results = [...results].sort((a, b) => {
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

export function addTag(wallpaperId: string, tagName: string): void {
  const wallpaper = getWallpaper(wallpaperId)
  if (!wallpaper) return
  if (!wallpaper.tags.includes(tagName)) {
    wallpaper.tags.push(tagName)
    upsertWallpaper(wallpaper, false)
  }
  const tags = store.get('tags')
  if (!tags.includes(tagName)) {
    tags.push(tagName)
    store.set('tags', tags.sort())
  }
}

export function removeTag(wallpaperId: string, tagName: string): void {
  const wallpaper = getWallpaper(wallpaperId)
  if (!wallpaper) return
  wallpaper.tags = wallpaper.tags.filter((t) => t !== tagName)
  upsertWallpaper(wallpaper, false)
}

export function getAllTags(): string[] {
  return store.get('tags')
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

  const existing = getWallpaper(workshopId) ?? undefined
  const details = (await safeGetWorkshopDetails([workshopId])).get(workshopId)
  const authorSteamId = existing?.authorSteamId ?? details?.authorSteamId
  const pj = readProjectJson(localPath)
  if (!pj) {
    const meta = await buildIncompleteMeta(workshopId, localPath, existing, details?.tags, authorSteamId)
    upsertWallpaper(meta)
    return meta
  }

  const meta = buildMeta(workshopId, localPath, pj, existing, details?.timeUpdated, authorSteamId, details?.tags)
  upsertWallpaper(meta)
  // a preset waiting on this item as its dependency can be decided now
  hdrUndecided.clear()
  queueHdrCheck()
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

  const details = /^\d+$/.test(id) ? (await safeGetWorkshopDetails([id])).get(id) : undefined
  const meta = await buildLocalMeta(id, localPath, existing, details)
  if (!meta) return null
  upsertWallpaper(meta)
  queueHdrCheck()
  return meta
}

export {
  applyWallpaperChanges,
  deleteWallpaper,
  onVideoDurationsChanged,
  probeMissingDurations,
  refreshVideoProbe,
  updateWallpaper,
  upsertWallpaper
} from './library-records'
export { deriveRatingFromTags, normalizeRating, normalizeType, readProjectJson, stricterRating } from './library-meta'
export { getWallpaper } from './library-store'
export { getAllFolders, createFolder, renameFolder, deleteFolder, deleteFolders, addItemsToFolder, removeItemsFromFolder, cleanupFolders, importWEConfig } from './library-folders'
export { checkUnavailableWallpapers } from './library-unavailable'
export { backfillResolutions, onHdrDetected, queueHdrCheck } from './library-backfill'
export { getDirSizeAsync, sizeRepairs } from './library-disk'
export { scanLibrary } from './library-scan'
