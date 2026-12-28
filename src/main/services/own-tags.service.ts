import * as path from 'path'
import { asRecord, type JsonRecord } from '@shared/jsonValues'
import { isOwnWallpaper, patchProjectTags, type OwnTagsPatch } from '@shared/ownWallpaper'
import type { TransferFailure } from '@shared/types'
import { genresOf, isGenreName, ratingTag } from '@shared/workshop-publish'
import { applyWallpaperChanges, normalizeRating } from './library.service'
import { forEachExclusively } from './library-transfer.service'
import { writeJsonTabbed } from './workshop-publish'
import { readStrictJson } from '../utils/projectJson'
import { t } from '../i18n'
import type { WallpaperPatch } from './library-records'

async function readProject(file: string): Promise<JsonRecord> {
  const project = asRecord(await readStrictJson(file).catch((err: unknown) => {
    throw new Error(t('ownTags.errProject'), { cause: err })
  }))
  if (!project) throw new Error(t('ownTags.errProject'))
  return project
}

/** Written to each project.json, so the changes last through a rescan and an upload takes them along */
export async function editOwnTags(ids: string[], request: OwnTagsPatch): Promise<{ changed: number; failed: TransferFailure[] }> {
  const patch: OwnTagsPatch = {
    add: genresOf({ tags: request.add }),
    remove: request.remove.filter(isGenreName),
    rating: ratingTag(request.rating) || undefined
  }
  const patches: WallpaperPatch[] = []
  try {
    const failed = await forEachExclusively(ids, t('ownTags.errBusy'), (id) => `editing the tags of ${id}`, async (wallpaper) => {
      if (!isOwnWallpaper(wallpaper)) throw new Error(t('ownTags.errNotOwn'))
      const file = path.join(wallpaper.localPath!, 'project.json')
      const project = patchProjectTags(await readProject(file), patch)
      await writeJsonTabbed(file, project)
      patches.push({
        id: wallpaper.id,
        patch: { tags: project.tags as string[], ...(patch.rating ? { contentRating: normalizeRating(patch.rating) } : {}) }
      })
    })
    return { changed: patches.length, failed }
  } finally {
    if (patches.length > 0) applyWallpaperChanges({ patches })
  }
}
