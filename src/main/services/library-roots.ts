import * as os from 'os'
import * as path from 'path'
import { getConfiguredBackupPath, getExtraLibraries, setExtraLibraries } from './config.service'
import { restartWatcher } from './watcher.service'

export function isTooBroad(dir: string): boolean {
  const resolved = path.resolve(dir)
  return resolved === path.parse(resolved).root || resolved === path.resolve(os.homedir())
}

export function addExtraLibrary(dir: string, name: string): void {
  const backup = getConfiguredBackupPath()
  if (backup && path.resolve(backup) === dir) return
  const libraries = getExtraLibraries()
  if (libraries.some((library) => path.resolve(library.path) === dir)) return
  setExtraLibraries([...libraries, { path: dir, name }])
  restartWatcher()
}
