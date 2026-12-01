import * as fs from 'fs'
import { readProjectJsonSync } from '../../../src/main/utils/projectJson'
import type { WallpaperMeta } from '@shared/types'

const projects = new Map<string, WallpaperMeta>()

export function registerProject(id: string, folder: string, file: string): void {
  projects.set(id, { id, localPath: folder, type: 'video', file, source: 'local' } as unknown as WallpaperMeta)
}

export function getWallpaper(id: string): WallpaperMeta | undefined {
  return projects.get(id)
}

export function getAllWallpapers(): WallpaperMeta[] {
  return [...projects.values()]
}

export function updateWallpaper(): void {}

export function refreshVideoProbe(): void {}

export async function getDirSizeAsync(dir: string): Promise<number> {
  let total = 0
  for (const entry of await fs.promises.readdir(dir, { withFileTypes: true })) {
    if (entry.isFile()) total += (await fs.promises.stat(`${dir}/${entry.name}`)).size
  }
  return total
}

export const readProjectJson = readProjectJsonSync

export function normalizeType(raw?: string): WallpaperMeta['type'] {
  switch (raw?.toLowerCase()) {
    case 'video': return 'video'
    case 'web': return 'web'
    case 'application': return 'application'
    default: return 'scene'
  }
}
