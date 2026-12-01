import type { WallpaperFolder, WallpaperMeta } from '@shared/types'
import { isH264 } from '@shared/video-tools'
import { WE_SHOW_ONLY } from '../../constants/weFilters'
import { hasDamagedFiles, isBackupOutdated, isH265, matchesCodecFilter } from '../../utils/wallpaper'
import { RATING_MAP, SOURCE_MAP, TYPE_MAP, hasTag, type LibraryFilterState } from './libraryFilters'

export interface SteamSets {
  liked: Set<string>
  disliked: Set<string>
  favorite: Set<string>
}

type FlagKey = Exclude<keyof LibraryFilterState, 'types' | 'ageRatings' | 'genres' | 'showOnly' | 'resolutions' | 'sources' | 'h264Only' | 'h265Only'>

interface StatusFlag<Count extends string> {
  flag: FlagKey
  count: Count
  test: (w: WallpaperMeta, sets: SteamSets) => boolean
}

function flags<const Rows extends StatusFlag<string>[]>(rows: Rows): Rows {
  return rows
}

const STATUS_FLAGS = flags([
  { flag: 'failedOnly', count: 'failed', test: (w) => !!w.downloadFailed },
  { flag: 'likedOnly', count: 'liked', test: (w, s) => s.liked.has(w.id) },
  { flag: 'dislikedOnly', count: 'disliked', test: (w, s) => s.disliked.has(w.id) },
  { flag: 'favoritesOnly', count: 'favorites', test: (w, s) => s.favorite.has(w.id) },
  { flag: 'unavailableOnly', count: 'unavailable', test: (w) => !!w.unavailable },
  { flag: 'outdatedBackupOnly', count: 'outdatedBackup', test: isBackupOutdated },
  { flag: 'damagedOnly', count: 'damaged', test: hasDamagedFiles },
  { flag: 'hdrOnly', count: 'hdr', test: (w) => !!w.hdr },
  { flag: 'hrtfOnly', count: 'hrtf', test: (w) => !!w.hrtf }
])

export type StatusCountKey = (typeof STATUS_FLAGS)[number]['count'] | 'h264' | 'h265'

function pick(selected: string[], map: Record<string, string>): string[] {
  return selected.map((key) => map[key]).filter(Boolean)
}

export function filterWallpapers(all: WallpaperMeta[], state: LibraryFilterState, sets: SteamSets): WallpaperMeta[] {
  const types = pick(state.types, TYPE_MAP)
  const ratings = pick(state.ageRatings, RATING_MAP)
  const sources = pick(state.sources, SOURCE_MAP)
  const active = STATUS_FLAGS.filter((f) => state[f.flag])
  const codecOn = state.h264Only || state.h265Only

  return all.filter((w) => {
    if (state.types.length > 1 && !types.includes(w.type)) return false
    if (state.ageRatings.length > 1 && !ratings.includes(w.contentRating ?? 'uncategorized')) return false
    if (state.genres.length > 0 && !state.genres.some((g) => w.tags.includes(g))) return false
    if (state.showOnly.length > 0 && !state.showOnly.every((tag) => hasTag(w.tags, tag))) return false
    if (state.resolutions.length > 0 && !state.resolutions.some((r) => w.resolutions?.includes(r))) return false
    if (state.sources.length > 0 && !sources.includes(w.source)) return false
    if (!active.every((f) => f.test(w, sets))) return false
    return !codecOn || matchesCodecFilter(w.videoCodec, state)
  })
}

export function statusCounts(all: WallpaperMeta[], sets: SteamSets): Record<StatusCountKey, number> {
  const counts = { h264: 0, h265: 0 } as Record<StatusCountKey, number>
  for (const f of STATUS_FLAGS) counts[f.count] = 0
  for (const w of all) {
    if (isH264(w.videoCodec)) counts.h264++
    if (isH265(w.videoCodec)) counts.h265++
    for (const f of STATUS_FLAGS) if (f.test(w, sets)) counts[f.count]++
  }
  return counts
}

export function folderTotals(folders: WallpaperFolder[], existing: Set<string>) {
  const inFolders = new Set<string>()
  const counts = new Map<string, number>()
  for (const f of folders) {
    const present = f.items.filter((id) => existing.has(id))
    for (const id of present) inFolders.add(id)
    counts.set(f.id, present.length)
  }
  return { inFolders, counts }
}

export function itemsOfFolder(filtered: WallpaperMeta[], unsorted: WallpaperMeta[], folders: WallpaperFolder[], activeFolder: string | null) {
  if (!activeFolder) return unsorted
  const folder = folders.find((f) => f.id === activeFolder)
  if (!folder) return filtered
  const members = new Set(folder.items)
  return filtered.filter((w) => members.has(w.id))
}

export function resolutionTotals(all: WallpaperMeta[]) {
  const counts = new Map<string, number>()
  for (const w of all) {
    for (const r of w.resolutions ?? []) counts.set(r, (counts.get(r) ?? 0) + 1)
  }
  return counts
}

export function showOnlyTotals(all: WallpaperMeta[]) {
  return new Map(WE_SHOW_ONLY.map((item) => [item.tag, all.filter((w) => hasTag(w.tags, item.tag)).length]))
}
