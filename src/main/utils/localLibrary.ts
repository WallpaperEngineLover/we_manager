import * as fs from 'fs'
import * as path from 'path'

export interface LocalWallpaperFolder {
  id: string
  localPath: string
}

const WORKSHOP_ID = /^\d+$/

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
  let pj: { workshopid?: unknown } | null
  try {
    pj = JSON.parse(await fs.promises.readFile(path.join(dir, 'project.json'), 'utf8'))
  } catch {
    return null
  }
  const name = path.basename(dir)
  if (WORKSHOP_ID.test(name)) return name
  const id = pj?.workshopid
  const fromProject = typeof id === 'string' || typeof id === 'number' ? String(id) : ''
  return WORKSHOP_ID.test(fromProject) ? fromProject : name
}

export async function findLocalWallpapers(
  roots: string[]
): Promise<{ found: LocalWallpaperFolder[]; mounted: string[] }> {
  const found: LocalWallpaperFolder[] = []
  const mounted: string[] = []
  const seen = new Set<string>()

  for (const root of roots) {
    let entries: fs.Dirent[]
    try {
      entries = await fs.promises.readdir(root, { withFileTypes: true })
    } catch {
      continue
    }
    mounted.push(root)

    const dirs = entries.filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name)
    const ids: (string | null)[] = Array.from({ length: dirs.length }, () => null)
    let next = 0
    const worker = async (): Promise<void> => {
      while (next < dirs.length) {
        const i = next++
        ids[i] = await localWallpaperId(path.join(root, dirs[i]))
      }
    }
    await Promise.all(Array.from({ length: 4 }, worker))

    dirs.forEach((name, i) => {
      const id = ids[i]
      if (!id || seen.has(id)) return
      seen.add(id)
      found.push({ id, localPath: path.join(root, name) })
    })
  }

  return { found, mounted }
}
