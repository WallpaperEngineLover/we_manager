import * as fs from 'fs'
import * as path from 'path'
import { IpcChannels } from '@shared/ipc-channels'
import type { WallpaperMeta } from '@shared/types'
import { getAllWallpapers, importLocalWallpaper, importWallpaperById } from './library.service'
import { getExtraLibraryRoots, getWorkshopPath } from '../utils/paths'
import { forEachLimit } from '../utils/concurrency'
import { getMainWindow, sendToRenderer } from '../utils/notifyWindow'

const LIST_PARALLEL = 16

// Steam creates the workshop folder with the first download, and a drive can be mounted, unplugged and come back at any time
const RECHECK_MS = 15_000

interface Watched {
  watcher: fs.FSWatcher
  /** a drive mounted over the folder, or plugged in again, is another place under the same path */
  place: string
}

const placeOf = (stat: fs.Stats): string => `${stat.dev}:${stat.ino}`

const watched = new Map<string, Watched>()
const failed = new Set<string>()
let recheckTimer: ReturnType<typeof setInterval> | undefined

export function startWatcher(): void {
  restartWatcher()
  clearInterval(recheckTimer)
  recheckTimer = setInterval(() => void watchLateFolders(), RECHECK_MS)
  recheckTimer.unref()
}

// filesystems without a creation time report none (0), a recycled inode alone would then look like the old folder
const bornAt = (stat: fs.Stats): number => (stat.birthtimeMs > 0 ? stat.birthtimeMs : stat.mtimeMs)
const signature = (stat: fs.Stats): string => `${stat.ino}:${bornAt(stat)}`

type ImportFolder = (name: string, fullPath: string) => Promise<WallpaperMeta | null>

async function listExisting(watchPath: string, startedAt: number, known: Map<string, string>): Promise<void> {
  try {
    const folders = (await fs.promises.readdir(watchPath, { withFileTypes: true })).filter((entry) => entry.isDirectory())
    await forEachLimit(folders, LIST_PARALLEL, async (entry) => {
      try {
        const stat = await fs.promises.stat(path.join(watchPath, entry.name))
        if (bornAt(stat) < startedAt) known.set(entry.name, signature(stat))
      } catch { /* gone or unreadable, it counts as new when an event comes for it */ }
    })
  } catch (err) {
    console.warn(`[Watcher] Could not list ${watchPath}: ${(err as Error).message}`)
  }
}

// a failed or empty import must not leave the folder marked as known, or it would never be tried again
function importDetected(filename: string, fullPath: string, sig: string, known: Map<string, string>, importFolder: ImportFolder): Promise<void> {
  const forget = () => { if (known.get(filename) === sig) known.delete(filename) }
  console.log('[Watcher] New wallpaper detected:', fullPath)
  return importFolder(filename, fullPath).then((meta) => {
    if (!meta) {
      forget()
      return
    }
    sendToRenderer(IpcChannels.EVENT_LIBRARY_CHANGED)
  }).catch((err: unknown) => {
    forget()
    console.error(`[Watcher] Import of ${filename} failed:`, err)
  })
}

// what a folder that appeared late already holds came in while nothing was watching
async function importUnlisted(watchPath: string, known: Map<string, string>, importFolder: ImportFolder): Promise<void> {
  const listed = new Set(getAllWallpapers().map((w) => w.localPath))
  for (const [name, sig] of known) {
    const fullPath = path.join(watchPath, name)
    if (!name.startsWith('.') && !listed.has(fullPath)) await importDetected(name, fullPath, sig, known, importFolder)
  }
}

function watchNewFolders(watchPath: string, importFolder: ImportFolder, late: boolean): void {
  console.log('[Watcher] Watching', watchPath)

  // libuv reports a chmod on a folder as a rename (IN_ISDIR): a folder is new only when its name is unknown or its inode/creation time differ
  const known = new Map<string, string>()
  const startedAt = Date.now()
  const listed = listExisting(watchPath, startedAt, known)
  const timers = new Map<string, ReturnType<typeof setTimeout>>()

  const check = async (filename: string, fullPath: string): Promise<void> => {
    let stat: fs.Stats
    try {
      stat = await fs.promises.stat(fullPath)
    } catch {
      known.delete(filename)
      return
    }
    if (!stat.isDirectory()) return
    if (bornAt(stat) < startedAt) {
      await listed
    }
    const sig = signature(stat)
    if (known.get(filename) === sig) return
    known.set(filename, sig)

    void importDetected(filename, fullPath, sig, known, importFolder)
  }

  const place = placeOf(fs.statSync(watchPath))
  const watcher = fs.watch(watchPath, { persistent: false }, (event, filename) => {
    if (event !== 'rename' || !filename || filename.startsWith('.')) return

    // give Steam a moment to finish creating the directory, several events for one folder count once
    const fullPath = path.join(watchPath, filename)
    clearTimeout(timers.get(filename))
    timers.set(filename, setTimeout(() => {
      timers.delete(filename)
      void check(filename, fullPath)
    }, 1000))
  })
  watcher.on('error', (err) => { console.warn(`[Watcher] ${watchPath}: ${err.message}`) })
  watcher.on('close', () => { for (const timer of timers.values()) clearTimeout(timer); timers.clear() })
  watched.set(watchPath, { watcher, place })
  failed.delete(watchPath)
  if (late) void listed.then(() => importUnlisted(watchPath, known, importFolder))
}

// a folder that cannot be read, or no inotify watch left, must not stop the others or the start of the app
function tryWatch(watchPath: string, importFolder: ImportFolder, late: boolean): void {
  try {
    watchNewFolders(watchPath, importFolder, late)
  } catch (err) {
    if (!failed.has(watchPath)) console.warn(`[Watcher] Cannot watch ${watchPath}: ${(err as Error).message}`)
    failed.add(watchPath)
  }
}

// never created here, a missing one is usually an unmounted drive
function wantedFolders(): Map<string, ImportFolder> {
  const wanted = new Map<string, ImportFolder>(getExtraLibraryRoots().map((root) => [root, (_name, fullPath) => importLocalWallpaper(fullPath)]))
  return wanted.set(getWorkshopPath(), (name) => importWallpaperById(name))
}

let rechecking = false

export async function watchLateFolders(): Promise<void> {
  // a drive that hangs would take another thread of the pool with every look
  if (rechecking) return
  rechecking = true
  try {
    for (const [folder, importFolder] of wantedFolders()) {
      const active = watched.get(folder)
      const stat = await fs.promises.stat(folder).catch(() => null)
      if (watched.get(folder) !== active || (active && stat && active.place === placeOf(stat))) continue
      active?.watcher.close()
      watched.delete(folder)
      if (stat?.isDirectory()) tryWatch(folder, importFolder, true)
    }
  } finally {
    rechecking = false
  }
}

export function restartWatcher(): void {
  for (const { watcher } of watched.values()) watcher.close()
  watched.clear()
  if (!getMainWindow()) return

  for (const [folder, importFolder] of wantedFolders()) {
    if (fs.existsSync(folder)) tryWatch(folder, importFolder, false)
    else console.warn(`[Watcher] Folder is not available: ${folder}`)
  }
}
