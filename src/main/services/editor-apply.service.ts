import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { getExtraLibraries, setExtraLibraries, getConfiguredBackupPath } from './config.service'
import { importLocalWallpaper, getWallpaper, updateWallpaper } from './library.service'
import { expandScreen, isShownOn, showWallpaper } from './display.service'
import { releasePlaylistScreen } from './playlist-player.service'
import { restartWatcher } from './watcher.service'
import { isInsideDir } from '../utils/contained'
import { isDir } from '../utils/fsutil'
import { getWorkshopPath } from '../utils/paths'

const EDITOR_LIBRARY_NAME = 'Wallpaper Editor'

function isTooBroad(dir: string): boolean {
  const resolved = path.resolve(dir)
  return resolved === path.parse(resolved).root || resolved === path.resolve(os.homedir())
}

function insideWorkshop(folder: string): boolean {
  return isInsideDir(getWorkshopPath(), folder, true)
}

function registerLibrary(dir: string): boolean {
  const libraries = getExtraLibraries()
  if (libraries.some((l) => path.resolve(l.path) === dir)) return false
  const backup = getConfiguredBackupPath()
  if (backup && path.resolve(backup) === dir) return false
  setExtraLibraries([...libraries, { path: dir, name: EDITOR_LIBRARY_NAME }])
  restartWatcher()
  return true
}

export async function applyEditorWallpaper(folderArg: string): Promise<{ id: string; title: string }> {
  const folder = path.resolve(folderArg)
  if (!(await isDir(folder)) || !fs.existsSync(path.join(folder, 'project.json'))) {
    throw new Error(`${folder} is not a wallpaper folder (no project.json)`)
  }
  if (insideWorkshop(folder)) throw new Error('A folder of the Steam Workshop content is not applied from the editor')

  const parent = path.dirname(folder)
  if (isTooBroad(parent)) throw new Error(`${parent} is too broad to list as a library`)
  registerLibrary(parent)

  const meta = await importLocalWallpaper(folder)
  if (!meta) throw new Error(`${folder} could not be added to the library (another entry already has its id)`)

  for (const target of expandScreen(undefined)) releasePlaylistScreen(target)
  await showWallpaper(meta, undefined)

  if (isShownOn(meta.id, undefined)) {
    const current = getWallpaper(meta.id)
    updateWallpaper(meta.id, { appliedCount: (current?.appliedCount ?? 0) + 1, lastAppliedAt: Date.now() })
  }
  return { id: meta.id, title: meta.title }
}
