import type { WallpaperMeta } from './types'
import { ratingTag } from './workshop-publish'

// a folder of the user's own in a library folder, neither a Workshop download nor a backup of one
export function isOwnFolder(w: Pick<WallpaperMeta, 'source' | 'localPath'>): boolean {
  return w.source === 'local' && !!w.localPath
}

/** Made or added by the user: a Workshop item moved or copied into a library folder keeps its id as the folder name */
export function isOwnWallpaper(w: Pick<WallpaperMeta, 'source' | 'localPath'>): boolean {
  return isOwnFolder(w) && !/^\d+$/.test(w.localPath?.replace(/\/+$/, '').split('/').at(-1) ?? '')
}

export interface OwnTagsPatch {
  add: string[]
  remove: string[]
  rating?: string
}

export function patchProjectTags(project: Record<string, unknown>, { add, remove, rating }: OwnTagsPatch): Record<string, unknown> {
  const drop = new Set([...remove, ...add].map((tag) => tag.toLowerCase()))
  const before = Array.isArray(project.tags) ? project.tags.filter((tag): tag is string => typeof tag === 'string') : []
  // a rating among the tags would win over a milder contentrating
  const kept = before.filter((tag) => !drop.has(tag.toLowerCase()) && !(rating && ratingTag(tag)))
  return { ...project, tags: [...kept, ...add], ...(rating ? { contentrating: rating } : {}) }
}
