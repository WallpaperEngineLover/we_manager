import * as fs from 'fs'
import * as path from 'path'
import { isWorkshopId } from './localLibrary'

export interface TreeResult {
  changed: number
  failed: number
  firstError?: string
  rootRefused?: boolean
}

const OWNER_WRITE = 0o200
const WORKERS = 16
const MAX_LOGGED_FAILURES = 30

// directories are taken by several workers at once, a worker that finds the queue empty waits while others may still add to it
async function walkConcurrently(root: string, walkDir: (dir: string, enqueue: (dir: string) => void) => Promise<void>): Promise<void> {
  const queue = [root]
  let active = 0
  let sleeping: (() => void)[] = []
  const wake = (): void => {
    const waiting = sleeping
    sleeping = []
    for (const resume of waiting) resume()
  }
  const enqueue = (dir: string): void => {
    queue.push(dir)
    wake()
  }
  const worker = async (): Promise<void> => {
    for (;;) {
      const dir = queue.pop()
      if (dir === undefined) {
        if (active === 0) return
        await new Promise<void>((resolve) => sleeping.push(resolve))
        continue
      }
      active++
      try {
        await walkDir(dir, enqueue)
      } finally {
        active--
        if (active === 0) wake()
      }
    }
  }
  await Promise.all(Array.from({ length: WORKERS }, worker))
}

// Steam runs as the owner, so only the owner write bit is touched and group/other never change.
// Symlinks are skipped, chmod would follow them out of the tree.
export async function setTreeWritable(root: string, writable: boolean): Promise<TreeResult> {
  const result: TreeResult = { changed: 0, failed: 0 }

  const fail = (target: string, err: unknown): void => {
    result.failed++
    result.firstError ??= `${target}: ${(err as Error).message}`
    if (result.failed <= MAX_LOGGED_FAILURES) console.warn(`[WorkshopLock] Skipped ${target}: ${(err as Error).message}`)
  }

  const apply = async (target: string, mode: number): Promise<void> => {
    const next = writable ? mode | OWNER_WRITE : mode & ~OWNER_WRITE
    if (next === mode) return
    try {
      await fs.promises.chmod(target, next)
      result.changed++
    } catch (err) {
      fail(target, err)
      if (target === root) result.rootRefused = true
    }
  }

  let rootMode = 0
  try {
    root = await fs.promises.realpath(root)
    const stat = await fs.promises.lstat(root)
    if (!stat.isDirectory()) return result
    rootMode = stat.mode & 0o7777
  } catch (err) {
    fail(root, err)
    return result
  }

  const walkDir = async (dir: string, enqueue: (dir: string) => void): Promise<void> => {
    let entries: fs.Dirent[]
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true })
    } catch (err) {
      fail(dir, err)
      return
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue
      const full = path.join(dir, entry.name)
      try {
        const stat = await fs.promises.lstat(full)
        await apply(full, stat.mode & 0o7777)
        if (entry.isDirectory()) enqueue(full)
      } catch (err) {
        fail(full, err)
      }
    }
  }

  await walkConcurrently(root, walkDir)
  // root goes last so an interrupted run leaves isTreeLocked false
  await apply(root, rootMode)
  return result
}

export async function findForeignEntry(root: string): Promise<string | null> {
  const entries = await fs.promises.readdir(root, { withFileTypes: true })
  const real = await fs.promises.realpath(root).catch(() => root)
  if (path.basename(real) === 'content' && path.basename(path.dirname(real)) === 'workshop') {
    return entries.find((e) => e.isDirectory())?.name ?? null
  }
  const foreign = entries.find((e) => !e.name.startsWith('.') && !(isWorkshopId(e.name) && (e.isDirectory() || e.isSymbolicLink())))
  return foreign?.name ?? null
}

/** By mode bits, root ignores them in access() */
export async function isTreeLocked(root: string): Promise<boolean> {
  try {
    const stat = await fs.promises.stat(root)
    return stat.isDirectory() && (stat.mode & OWNER_WRITE) === 0
  } catch {
    return false
  }
}
