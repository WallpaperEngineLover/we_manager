import * as os from 'os'
import * as path from 'path'
import type { MessageKey } from '@shared/i18n'
import type { ExtraLibrary } from '@shared/types'
import { getConfiguredBackupPath, getConfiguredWorkshopPath, getExtraLibraries } from './config.service'
import { isTooBroad } from './library-roots'
import { isDir, resolveLinks } from '../utils/fsutil'
import { getWorkshopPath } from '../utils/paths'
import { t } from '../i18n'

const real = (dir: string): string => resolveLinks(path.resolve(dir))

function refuse(key: MessageKey, dir: string): never {
  throw new Error(t(key, { path: dir }))
}

function absolute(typed: string): string {
  const dir = typed.replace(/^~(?=\/|$)/, os.homedir())
  return path.isAbsolute(dir) ? dir : refuse('folderChoice.notAbsolute', typed)
}

const isLibrary = (dir: string): boolean => getExtraLibraries().some((library) => real(library.path) === real(dir))
const isBackup = (dir: string): boolean => {
  const backup = getConfiguredBackupPath()
  return !!backup && real(backup) === real(dir)
}

// what is saved already stays allowed, only a new choice is looked at

export function chosenWorkshopFolder(typed: string): string {
  if (typed === getConfiguredWorkshopPath()) return typed
  const dir = absolute(typed)
  if (isBackup(dir)) refuse('folderChoice.isBackup', dir)
  if (isLibrary(dir)) refuse('folderChoice.isLibrary', dir)
  return dir
}

export async function chosenBackupFolder(typed: string): Promise<string> {
  if (typed === getConfiguredBackupPath()) return typed
  const dir = absolute(typed)
  if (!(await isDir(dir))) refuse('folderChoice.missing', dir)
  if (isTooBroad(dir)) refuse('folderChoice.tooBroad', dir)
  if (real(dir) === real(getWorkshopPath())) refuse('folderChoice.isWorkshop', dir)
  if (isLibrary(dir)) refuse('folderChoice.isLibrary', dir)
  return dir
}

export function chosenLibraries(libraries: ExtraLibrary[]): ExtraLibrary[] {
  const saved = new Set(getExtraLibraries().map((library) => library.path))
  return libraries.map((library) => {
    if (saved.has(library.path)) return library
    const dir = absolute(library.path)
    if (isTooBroad(dir)) refuse('folderChoice.tooBroad', dir)
    if (real(dir) === real(getWorkshopPath())) refuse('folderChoice.isWorkshop', dir)
    if (isBackup(dir)) refuse('folderChoice.isBackup', dir)
    if (isLibrary(dir)) refuse('folderChoice.isLibrary', dir)
    return { ...library, path: dir }
  })
}
