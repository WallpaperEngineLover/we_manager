import * as path from 'path'
import type { WallpaperMeta } from '@shared/types'
import type { IncomingItem } from '@shared/playlistFile'
import { isWorkshopId } from '../utils/localLibrary'

const WORKSHOP_FILE = /\/431960\/(\d+)\//
const WE_PROJECT = /\/wallpaper_engine\/projects\/[^/]+\/([^/]+)\//i

export type Matcher = (item: IncomingItem) => string | null

const toUnix = (file: string): string => file.replace(/\\/g, '/').replace(/^z:/i, '')

export function workshopIdOf({ wallpaperId, file }: IncomingItem): string | undefined {
  const id = wallpaperId ?? WORKSHOP_FILE.exec(toUnix(file ?? ''))?.[1]
  return id && isWorkshopId(id) ? id : undefined
}

export function noteUnmatched(item: IncomingItem, report: { missingIds: string[]; unmatched: number }): void {
  const id = workshopIdOf(item)
  if (!id) report.unmatched++
  else if (!report.missingIds.includes(id)) report.missingIds.push(id)
}

export function libraryMatcher(wallpapers: WallpaperMeta[]): Matcher {
  const ids = new Set(wallpapers.map((w) => w.id))
  const byFolder = new Map<string, string>()
  const localByName = new Map<string, string[]>()
  for (const w of wallpapers) {
    if (!w.localPath) continue
    byFolder.set(path.resolve(w.localPath), w.id)
    if (w.source === 'workshop') continue
    const name = path.basename(w.localPath)
    localByName.set(name, [...(localByName.get(name) ?? []), w.id])
  }

  return (item) => {
    if (item.wallpaperId) return ids.has(item.wallpaperId) ? item.wallpaperId : null
    if (!item.file) return null
    const workshopId = workshopIdOf(item)
    if (workshopId && ids.has(workshopId)) return workshopId
    const file = toUnix(item.file)
    for (let dir = path.posix.dirname(file); dir !== path.posix.dirname(dir); dir = path.posix.dirname(dir)) {
      const exact = byFolder.get(dir)
      if (exact) return exact
    }
    // Wallpaper Engine's own projects folder is somewhere else on another machine
    const project = WE_PROJECT.exec(file)?.[1]
    const named = project ? localByName.get(project) : undefined
    return named?.length === 1 ? named[0] : null
  }
}
