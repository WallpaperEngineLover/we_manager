import * as fs from 'fs'
import * as path from 'path'
import { IpcChannels } from '@shared/ipc-channels'
import type { WallpaperMeta } from '@shared/types'
import { importLocalWallpaper, importWallpaperById } from './library.service'
import { getExtraLibraryRoots, getWorkshopPath } from '../utils/paths'
import { forEachLimit } from '../utils/concurrency'
import { getMainWindow, sendToRenderer } from '../utils/notifyWindow'

const LIST_PARALLEL = 16

let activeWatchers: fs.FSWatcher[] = []

export function startWatcher(): void {
  restartWatcher()
}

// filesystems without a creation time report none (0), a recycled inode alone would then look like the old folder
const bornAt = (stat: fs.Stats): number => (stat.birthtimeMs > 0 ? stat.birthtimeMs : stat.mtimeMs)
const signature = (stat: fs.Stats): string => `${stat.ino}:${bornAt(stat)}`

type ImportFolder = (name: string, fullPath: string) => Promise<WallpaperMeta | null>

// the folders that were there before the watcher started, by signature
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
function importDetected(filename: string, fullPath: string, sig: string, known: Map<string, string>, importFolder: ImportFolder): void {
  const forget = () => { if (known.get(filename) === sig) known.delete(filename) }
  console.log('[Watcher] New wallpaper detected:', fullPath)
  importFolder(filename, fullPath).then((meta) => {
    if (!meta) {
      forget()
      return
    }
    sendToRenderer(IpcChannels.EVENT_WALLPAPER_IMPORTED, meta)
  }).catch((err: unknown) => {
    forget()
    console.error(`[Watcher] Import of ${filename} failed:`, err)
  })
}

function watchNewFolders(watchPath: string, importFolder: ImportFolder): void {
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

    importDetected(filename, fullPath, sig, known, importFolder)
  }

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
  activeWatchers.push(watcher)
}

export function restartWatcher(): void {
  for (const watcher of activeWatchers) watcher.close()
  activeWatchers = []
  if (!getMainWindow()) return

  const workshopPath = getWorkshopPath()
  let workshopReady = fs.existsSync(workshopPath)
  if (!workshopReady) {
    console.warn(`[Watcher] Workshop path does not exist: ${workshopPath}`)
    try {
      fs.mkdirSync(workshopPath, { recursive: true })
      workshopReady = true
    } catch {
    }
  }
  if (workshopReady) watchNewFolders(workshopPath, (name) => importWallpaperById(name))

  // never created here, a missing one is usually an unmounted drive
  for (const root of getExtraLibraryRoots()) {
    if (!fs.existsSync(root)) {
      console.warn(`[Watcher] Library folder is not available: ${root}`)
      continue
    }
    watchNewFolders(root, (_name, fullPath) => importLocalWallpaper(fullPath))
  }
}
