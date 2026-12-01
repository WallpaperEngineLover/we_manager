import * as fs from 'fs'
import * as path from 'path'
import { isInsideDir } from './contained'
import { exists } from './fsutil'

let lockedRoots: string[] = []

export function setLockedRoots(roots: string[]): void {
  lockedRoots = roots.map((root) => path.resolve(root))
}

export function setLockedRoot(root: string | null): void {
  setLockedRoots(root ? [root] : [])
}

export function isWorkshopLocked(): boolean {
  return lockedRoots.length > 0
}

export function isInLockedWorkshop(target: string): boolean {
  return lockedRoots.some((root) => isInsideDir(root, target, true))
}

export class WorkshopLockedError extends Error {}

export async function removeDirUnlessLocked(dir: string): Promise<boolean> {
  if (isInLockedWorkshop(dir)) return false
  await fs.promises.rm(dir, { recursive: true, force: true })
  return true
}

export async function removeWallpaperDir(dir: string, ignoreLock = false): Promise<void> {
  if (!ignoreLock && isInLockedWorkshop(dir) && (await exists(dir))) throw new WorkshopLockedError(`${dir} is in the locked workshop folder`)
  await fs.promises.rm(dir, { recursive: true, force: true })
}

/** puts `replacement` where `dir` is, dropping what was there */
export async function replaceWallpaperDir(dir: string, replacement: string, ignoreLock = false): Promise<void> {
  if (!ignoreLock && (isInLockedWorkshop(dir) || isInLockedWorkshop(replacement))) {
    throw new WorkshopLockedError(`${dir} is in the locked workshop folder`)
  }
  await fs.promises.rm(dir, { recursive: true, force: true })
  await fs.promises.rename(replacement, dir)
}
