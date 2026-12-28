import { spawn } from 'child_process'
import * as crypto from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import { OPTIMIZE_TEMP } from '@shared/video-tools'
import { listFilesWithSizes, type FileWithSize } from '../utils/fsutil'

export function hashFile(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256')
    const stream = fs.createReadStream(filePath)
    stream.on('error', reject)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('end', () => { resolve(hash.digest('hex')) })
  })
}

export async function walkFiles(dirPath: string): Promise<FileWithSize[]> {
  const files = await listFilesWithSizes(dirPath, { skipShaderCache: true })
  return files.filter(({ relPath }) => !OPTIMIZE_TEMP.test(relPath))
}

export async function walkDirs(dirPath: string): Promise<string[]> {
  const entries = await fs.promises.readdir(dirPath, { withFileTypes: true })
  const nested = await Promise.all(
    entries.filter((e) => e.isDirectory()).map((e) => walkDirs(path.join(dirPath, e.name)))
  )
  return [dirPath, ...nested.flat()]
}

export async function findLink(dirPath: string): Promise<string | null> {
  for (const entry of await fs.promises.readdir(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name)
    if (entry.isSymbolicLink()) return full
    const inside = entry.isDirectory() ? await findLink(full) : null
    if (inside) return inside
  }
  return null
}

const SYNC_TIMEOUT_MS = 120_000

// fsync leaves atime updates from the hash reads, unlinks and directory changes in the journal, so the whole
// filesystem is flushed (sync -f), with a plain sync where that flag is missing
function syncOnce(target: string): Promise<void> {
  const run = (args: string[]): Promise<{ code: number | null; timedOut: boolean }> =>
    new Promise((resolve) => {
      const child = spawn('sync', args, { stdio: 'ignore' })
      // a sync stuck in uninterruptible I/O ignores signals, so the wait ends here and not on the exit
      const giveUp = setTimeout(() => {
        child.kill('SIGKILL')
        resolve({ code: null, timedOut: true })
      }, SYNC_TIMEOUT_MS)
      child.on('error', () => {
        clearTimeout(giveUp)
        resolve({ code: null, timedOut: false })
      })
      child.on('close', (code, signal) => {
        clearTimeout(giveUp)
        resolve({ code, timedOut: code === null && signal !== null })
      })
    })
  return run(['-f', target]).then(async (first) => {
    if (first.timedOut) {
      console.warn(`[Backup] sync of ${target} did not finish in ${SYNC_TIMEOUT_MS / 1000} s`)
      return
    }
    if (first.code !== null && first.code !== 0) await run([])
  })
}

interface SyncSlot {
  running: Promise<void>
  queued: Promise<void> | null
}

const syncSlots = new Map<number, SyncSlot>()

function startSync(dev: number, target: string): Promise<void> {
  const slot: SyncSlot = { running: syncOnce(target), queued: null }
  syncSlots.set(dev, slot)
  void slot.running.then(() => {
    if (syncSlots.get(dev) === slot) syncSlots.delete(dev)
  })
  return slot.running
}

// copies run side by side and a sync flushes the whole filesystem: callers that arrive while one is running share
// the next one, which starts after theirs wrote everything
export async function syncFilesystem(target: string): Promise<void> {
  const dev = await fs.promises.stat(target).then((st) => st.dev, () => -1)
  const slot = syncSlots.get(dev)
  if (!slot) return startSync(dev, target)
  slot.queued ??= slot.running.then(() => startSync(dev, target))
  return slot.queued
}

// fsynced pages are clean, so iflag=nocache can evict them and the hash check reads the disk
export function dropPageCache(dir: string): Promise<void> {
  return new Promise((resolve) => {
    const child = spawn(
      'find',
      [dir, '-type', 'f', '-exec', 'sh', '-c',
        'for f do dd if="$f" iflag=nocache count=0 status=none; done', 'sh', '{}', '+'],
      { stdio: 'ignore' }
    )
    child.on('error', () => { resolve() })
    child.on('close', () => { resolve() })
  })
}
