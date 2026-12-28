import * as fs from 'fs'
import * as path from 'path'
import { forEachLimit } from './concurrency'
import { parseProjectText } from './projectJson'

export interface LocalWallpaperFolder {
  id: string
  localPath: string
}

const WORKSHOP_ID = /^\d+$/

// a folder the user put into the workshop folder can have any name, and one such id fails a whole request to Steam
export const isWorkshopId = (id: string): boolean => WORKSHOP_ID.test(id)

/**
 * A local wallpaper keeps the id it was first imported under. Its folder is what identifies it: publishing writes `workshopid`
 * into project.json, which would otherwise turn the same folder into a new entry and drop its folders, playlist slots and settings.
 */
export function localIdsByPath(wallpapers: Record<string, { id: string; source?: string; localPath?: string }>): Map<string, string> {
  const ids = new Map<string, string>()
  for (const w of Object.values(wallpapers)) {
    if (w.source === 'local' && w.localPath) ids.set(w.localPath, w.id)
  }
  return ids
}

export async function localWallpaperId(dir: string): Promise<string | null> {
  let text: string
  try {
    text = await fs.promises.readFile(path.join(dir, 'project.json'), 'utf8')
  } catch {
    return null
  }
  const pj = parseProjectText(text)
  if (!pj && text.trim() !== 'null') return null
  const name = path.basename(dir)
  if (WORKSHOP_ID.test(name)) return name
  const id = pj?.workshopid
  const fromProject = typeof id === 'string' || typeof id === 'number' ? String(id) : ''
  return WORKSHOP_ID.test(fromProject) ? fromProject : name
}

export async function findLocalWallpapers(
  roots: string[],
  knownIds: ReadonlyMap<string, string> = new Map()
): Promise<{ found: LocalWallpaperFolder[]; mounted: string[] }> {
  const all: LocalWallpaperFolder[] = []
  const mounted: string[] = []

  for (const root of roots) {
    let entries: fs.Dirent[]
    try {
      entries = await fs.promises.readdir(root, { withFileTypes: true })
    } catch {
      continue
    }
    // empty is what a mount point looks like without its drive
    if (entries.some((e) => !e.name.startsWith('.'))) mounted.push(root)

    const dirs = entries.filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name)
    const ids = new Map<string, string | null>()
    await forEachLimit(dirs, 4, async (name) => {
      ids.set(name, await localWallpaperId(path.join(root, name)))
    })

    for (const name of dirs) {
      const id = ids.get(name)
      const localPath = path.join(root, name)
      if (id) all.push({ id: knownIds.get(localPath) ?? id, localPath })
    }
  }

  // of a published wallpaper and its copies, which all name one workshop id, a folder of the library keeps its entry
  const known = (f: LocalWallpaperFolder): boolean => knownIds.has(f.localPath)
  const seen = new Set<string>()
  const found = [...all.filter(known), ...all.filter((f) => !known(f))].filter(({ id }) => !seen.has(id) && seen.add(id))
  return { found, mounted }
}
