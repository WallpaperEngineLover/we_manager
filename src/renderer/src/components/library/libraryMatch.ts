import type { WallpaperFolder, WallpaperMeta } from '@shared/types'
import { isOwnWallpaper } from '@shared/ownWallpaper'
import { isH264 } from '@shared/video-tools'
import { WE_SHOW_ONLY } from '../../constants/weFilters'
import { hasTag } from '../../utils/tags'
import { hasDamagedFiles, isBackupOutdated, isH265, matchesCodecFilter } from '../../utils/wallpaper'
import { resolutionsPicked, type FlagKey, type LibraryFilterState } from './libraryFilters'

export interface SteamSets {
  liked: Set<string>
  disliked: Set<string>
  favorite: Set<string>
  playing: Set<string>
}

interface StatusFlag {
  flag: Exclude<FlagKey, 'h264Only' | 'h265Only'>
  test: (w: WallpaperMeta, sets: SteamSets) => boolean
}

const STATUS_FLAGS: StatusFlag[] = [
  { flag: 'playingOnly', test: (w, s) => s.playing.has(w.id) },
  { flag: 'ownOnly', test: isOwnWallpaper },
  { flag: 'failedOnly', test: (w) => !!w.downloadFailed },
  { flag: 'likedOnly', test: (w, s) => s.liked.has(w.id) },
  { flag: 'dislikedOnly', test: (w, s) => s.disliked.has(w.id) },
  { flag: 'favoritesOnly', test: (w, s) => s.favorite.has(w.id) },
  { flag: 'unavailableOnly', test: (w) => !!w.unavailable },
  { flag: 'outdatedBackupOnly', test: isBackupOutdated },
  { flag: 'damagedOnly', test: hasDamagedFiles },
  { flag: 'hdrOnly', test: (w) => !!w.hdr },
  { flag: 'hrtfOnly', test: (w) => !!w.hrtf }
]

// the filters keep the tags as Steam writes them, an entry has them in lower case
const lower = (tags: string[]): string[] => tags.map((tag) => tag.toLowerCase())

export function filterWallpapers(all: WallpaperMeta[], state: LibraryFilterState, sets: SteamSets): WallpaperMeta[] {
  const types = lower(state.types)
  const ratings = lower(state.ageRatings)
  const sources = lower(state.sources)
  const resolutions = resolutionsPicked(state)
  const active = STATUS_FLAGS.filter((f) => state[f.flag])
  const codecOn = state.h264Only || state.h265Only

  return all.filter((w) => {
    if (state.types.length > 0 && !types.includes(w.type)) return false
    if (state.ageRatings.length > 0 && !ratings.includes(w.contentRating ?? 'uncategorized')) return false
    if (state.genres.length > 0 && !state.genres.some((g) => hasTag(w.tags, g))) return false
    if (state.showOnly.length > 0 && !state.showOnly.every((tag) => hasTag(w.tags, tag))) return false
    if (resolutions.length > 0 && !resolutions.some((r) => w.resolutions?.includes(r))) return false
    if (state.sources.length > 0 && !sources.includes(w.source)) return false
    if (!active.every((f) => f.test(w, sets))) return false
    return !codecOn || matchesCodecFilter(w.videoCodec, state)
  })
}

export function statusCounts(all: WallpaperMeta[], sets: SteamSets): Record<FlagKey, number> {
  const counts = { h264Only: 0, h265Only: 0 } as Record<FlagKey, number>
  for (const f of STATUS_FLAGS) counts[f.flag] = 0
  for (const w of all) {
    if (isH264(w.videoCodec)) counts.h264Only++
    if (isH265(w.videoCodec)) counts.h265Only++
    for (const f of STATUS_FLAGS) if (f.test(w, sets)) counts[f.flag]++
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
  return new Map(WE_SHOW_ONLY.map((tag) => [tag, all.filter((w) => hasTag(w.tags, tag)).length]))
}
