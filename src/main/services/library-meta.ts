import * as fs from 'fs'
import * as path from 'path'
import type { WallpaperMeta, WallpaperType, ContentRating } from '@shared/types'
import { resolutionsFromTags } from '@shared/resolutions'
import { findIgnoringCaseSync } from '../utils/fsutil'
import { isWorkshopId } from '../utils/localLibrary'
import { readProjectJsonSync, type ProjectJson } from '../utils/projectJson'
import { getDirSizeAsync } from './library-disk'
import { getWorkshopDetails, type WorkshopDetails } from './workshop.service'
import { isSteamRunning, getItemDownloadStatus } from './steam.service'

export const readProjectJson = readProjectJsonSync

// like the engine and Wallpaper Engine, a picture as the main file makes a still image wallpaper whatever the type says
const STILL_IMAGE_EXTENSIONS = new Set(['.png', '.bmp', '.jpeg', '.jpg', '.jfif'])

function isStillImageFile(file?: string): boolean {
  return !!file && STILL_IMAGE_EXTENSIONS.has(path.extname(file).toLowerCase())
}

export function normalizeType(raw?: string, file?: string): WallpaperType {
  if (isStillImageFile(file)) return 'image'
  switch (raw?.toLowerCase()) {
    case 'video': return 'video'
    case 'web': return 'web'
    case 'application': return 'application'
    case 'image': return 'image'
    default: return 'scene'
  }
}

export function normalizeRating(raw?: string): ContentRating {
  switch (raw?.toLowerCase()) {
    case 'everyone': return 'everyone'
    case 'questionable': return 'questionable'
    case 'mature': return 'mature'
    default: return 'uncategorized'
  }
}

// lets failed downloads without a project.json land in the right filters
function deriveTypeFromTags(tags: string[]): WallpaperType | undefined {
  const match = tags.find((t) => ['Video', 'Web', 'Application', 'Scene'].includes(t))
  return match ? normalizeType(match) : undefined
}

export function deriveRatingFromTags(tags: string[]): ContentRating | undefined {
  const match = tags.find((t) => ['Everyone', 'Questionable', 'Mature'].includes(t))
  return match ? normalizeRating(match) : undefined
}


const RATING_RESTRICTIVENESS: Record<ContentRating, number> = {
  uncategorized: 0,
  everyone: 1,
  questionable: 2,
  mature: 3
}

// contentrating and the tags can disagree, the stricter one wins
export function stricterRating(a: ContentRating, b?: ContentRating): ContentRating {
  if (!b) return a
  return RATING_RESTRICTIVENESS[b] > RATING_RESTRICTIVENESS[a] ? b : a
}

export async function safeGetWorkshopDetails(ids: string[]): Promise<Map<string, WorkshopDetails>> {
  try {
    return await getWorkshopDetails(ids.filter(isWorkshopId))
  } catch {
    return new Map()
  }
}

/** Without a time when that of the Workshop is not the one of the files here */
export type ItemDetails = Omit<WorkshopDetails, 'timeUpdated'> & { timeUpdated?: number }

// while Steam still holds an update back the files are the old ones, its time would hide it from the next scan
export async function detailsOfFiles(id: string, details: WorkshopDetails | undefined): Promise<ItemDetails | undefined> {
  if (!details || !isSteamRunning()) return details
  const { downloading, failed } = await getItemDownloadStatus(BigInt(id))
  return downloading || failed ? { ...details, timeUpdated: undefined } : details
}

export function buildMeta(
  workshopId: string,
  localPath: string,
  pj: ProjectJson,
  fileSize: number,
  existing?: WallpaperMeta,
  details?: ItemDetails
): WallpaperMeta {
  const now = Date.now()
  const { downloading: _d, downloadFailed: _df, ...existingRest } = existing ?? { appliedCount: 0, categories: [] }
  // the preview can still be downloading, the next scan picks it up
  const previewPath = findIgnoringCaseSync(localPath, pj.preview)
  // Steam can flag an item Mature later, only the live tags show that
  const fromProject = stricterRating(normalizeRating(pj.contentrating), deriveRatingFromTags(pj.tags ?? []))
  // without them the rating they led to before stays
  const live = details ? deriveRatingFromTags(details.tags) : isWorkshopId(workshopId) ? existing?.contentRating : undefined
  const contentRating = stricterRating(fromProject, live)
  return {
    ...existingRest,
    id: workshopId,
    title: pj.title ?? `Wallpaper ${workshopId}`,
    type: normalizeType(pj.type, pj.file),
    contentRating,
    description: pj.description,
    previewLocal: previewPath && fs.existsSync(previewPath) ? previewPath : undefined,
    previewUrl: undefined,
    localPath,
    file: pj.file,
    fileSize,
    createdAt: existing?.createdAt ?? now,
    updatedAt: details?.timeUpdated ? details.timeUpdated * 1000 : (existing?.updatedAt ?? now),
    subscribed: true,
    source: 'workshop',
    backupDir: existing?.backupDir ?? (existing?.source === 'backup' ? existing.localPath : undefined),
    tags: pj.tags ?? existing?.tags ?? [],
    resolutions: details ? resolutionsFromTags(details.tags) : existing?.resolutions,
    authorSteamId: existing?.authorSteamId ?? details?.authorSteamId,
    // content may have changed, detect features and verify again
    hdr: undefined,
    hrtf: undefined,
    verifyProblem: undefined
  }
}

export async function buildIncompleteMeta(
  workshopId: string,
  localPath: string,
  existing?: WallpaperMeta,
  details?: ItemDetails
): Promise<WallpaperMeta> {
  const now = Date.now()
  const workshopTags = details?.tags
  const { downloading, failed } = isSteamRunning()
    ? await getItemDownloadStatus(BigInt(workshopId))
    : { downloading: true, failed: false }
  const tags = workshopTags
    ? [...new Set([...(existing?.tags ?? []), ...workshopTags])]
    : (existing?.tags ?? [])
  return {
    ...existing,
    id: workshopId,
    title: existing?.title ?? `Wallpaper ${workshopId}`,
    type: (workshopTags && deriveTypeFromTags(workshopTags)) ?? existing?.type ?? 'scene',
    contentRating:
      (workshopTags && deriveRatingFromTags(workshopTags)) ?? existing?.contentRating ?? 'uncategorized',
    localPath,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    subscribed: true,
    appliedCount: existing?.appliedCount ?? 0,
    source: 'workshop',
    tags,
    resolutions: workshopTags ? resolutionsFromTags(workshopTags) : existing?.resolutions,
    categories: existing?.categories ?? [],
    downloading,
    downloadFailed: failed,
    authorSteamId: existing?.authorSteamId ?? details?.authorSteamId,
    backupDir: existing?.backupDir ?? (existing?.source === 'backup' ? existing.localPath : undefined),
    verifyProblem: undefined
  }
}

export async function buildLocalMeta(
  id: string,
  localPath: string,
  existing?: WallpaperMeta,
  details?: WorkshopDetails
): Promise<WallpaperMeta | null> {
  const pj = readProjectJson(localPath)
  return pj && localMeta(id, localPath, pj, await getDirSizeAsync(localPath, true), existing, details)
}

export function localMeta(
  id: string,
  localPath: string,
  pj: ProjectJson,
  fileSize: number,
  existing?: WallpaperMeta,
  details?: WorkshopDetails
): WallpaperMeta {
  return {
    ...buildMeta(id, localPath, pj, fileSize, existing, details),
    subscribed: false,
    source: 'local'
  }
}
