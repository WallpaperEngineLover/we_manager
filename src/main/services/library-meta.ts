import * as fs from 'fs'
import * as path from 'path'
import type { WallpaperMeta, WallpaperType, ContentRating } from '@shared/types'
import { resolutionsFromTags } from '@shared/resolutions'
import { containedPath } from '../utils/contained'
import { readProjectJsonSync, type ProjectJson } from '../utils/projectJson'
import { getDirSize, getDirSizeAsync } from './library-disk'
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
    return await getWorkshopDetails(ids)
  } catch {
    return new Map()
  }
}

export function buildMeta(
  workshopId: string,
  localPath: string,
  pj: ProjectJson | null,
  existing?: WallpaperMeta,
  workshopTimeUpdated?: number,
  authorSteamId?: string,
  liveWorkshopTags?: string[],
  fileSize?: number
): WallpaperMeta {
  const now = Date.now()
  const { downloading: _d, downloadFailed: _df, ...existingRest } = existing ?? { appliedCount: 0, categories: [] }
  // the preview can still be downloading, the next scan picks it up
  const previewPath = containedPath(localPath, pj?.preview)
  // Steam can flag an item Mature later, only the live tags show that
  const fromProject = stricterRating(normalizeRating(pj?.contentrating), deriveRatingFromTags(pj?.tags ?? []))
  const contentRating = stricterRating(fromProject, deriveRatingFromTags(liveWorkshopTags ?? []))
  return {
    ...existingRest,
    id: workshopId,
    title: pj?.title ?? `Wallpaper ${workshopId}`,
    type: normalizeType(pj?.type, pj?.file),
    contentRating,
    description: pj?.description,
    previewLocal: previewPath && fs.existsSync(previewPath) ? previewPath : undefined,
    previewUrl: undefined,
    localPath,
    file: pj?.file,
    fileSize: fileSize ?? getDirSize(localPath),
    createdAt: existing?.createdAt ?? now,
    updatedAt: workshopTimeUpdated ? workshopTimeUpdated * 1000 : (existing?.updatedAt ?? now),
    subscribed: true,
    source: 'workshop',
    backupDir: existing?.backupDir ?? (existing?.source === 'backup' ? existing.localPath : undefined),
    tags: pj?.tags ?? existing?.tags ?? [],
    resolutions: liveWorkshopTags ? resolutionsFromTags(liveWorkshopTags) : existing?.resolutions,
    authorSteamId: authorSteamId ?? existing?.authorSteamId,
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
  workshopTags?: string[],
  authorSteamId?: string
): Promise<WallpaperMeta> {
  const now = Date.now()
  const { downloading, failed } = isSteamRunning()
    ? await getItemDownloadStatus(BigInt(workshopId))
    : { downloading: true, failed: false }
  const tags = workshopTags
    ? [...new Set([...(existing?.tags ?? []), ...workshopTags])]
    : (existing?.tags ?? [])
  return {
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
    authorSteamId: authorSteamId ?? existing?.authorSteamId,
    backedUp: existing?.backedUp,
    backupOutdated: existing?.backupOutdated,
    backupDir: existing?.backupDir ?? (existing?.source === 'backup' ? existing.localPath : undefined)
  }
}

export async function buildLocalMeta(
  id: string,
  localPath: string,
  existing?: WallpaperMeta,
  details?: WorkshopDetails
): Promise<WallpaperMeta | null> {
  const pj = readProjectJson(localPath)
  if (!pj) return null
  const fileSize = await getDirSizeAsync(localPath, true)
  const authorSteamId = existing?.authorSteamId ?? details?.authorSteamId
  return {
    ...buildMeta(id, localPath, pj, existing, details?.timeUpdated, authorSteamId, details?.tags, fileSize),
    subscribed: false,
    source: 'local'
  }
}
