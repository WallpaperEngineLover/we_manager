import * as path from 'path'
import * as fs from 'fs'
import * as os from 'os'
import { app } from 'electron'
import { WE_APP_ID } from '@shared/constants'
import { getConfiguredBackupPath, getConfiguredWorkshopPath, getExtraLibraries } from '../services/config.service'
import { resolveLinks } from './fsutil'
import { dataHome } from './xdg'

export function getWorkshopPath(): string {
  return getConfiguredWorkshopPath() ?? getDefaultWorkshopPath()
}

export function getExtraLibraryRoots(): string[] {
  const skip = new Set(
    [getWorkshopPath(), getConfiguredBackupPath()].filter((p): p is string => !!p).map((p) => resolveLinks(path.resolve(p)))
  )
  const roots: string[] = []
  for (const library of getExtraLibraries()) {
    const resolved = path.resolve(library.path)
    const real = resolveLinks(resolved)
    if (skip.has(real)) continue
    skip.add(real)
    roots.push(resolved)
  }
  return roots
}

/** Also one that is not used as a library because it is the backup or workshop folder too */
export function isListedLibrary(dir: string): boolean {
  return getExtraLibraries().some((library) => path.resolve(library.path) === path.resolve(dir))
}

export function getSteamRoots(): string[] {
  const home = os.homedir()
  return [
    path.join(home, '.steam', 'steam'),
    path.join(home, '.local', 'share', 'Steam'),
    path.join(home, '.var', 'app', 'com.valvesoftware.Steam', '.local', 'share', 'Steam'),
    path.join(home, 'snap', 'steam', 'common', '.local', 'share', 'Steam')
  ]
}

export function getDefaultWorkshopPath(): string {
  const home = os.homedir()
  if (process.platform === 'linux') {
    const candidates = getSteamRoots().map((root) => path.join(root, 'steamapps', 'workshop', 'content', String(WE_APP_ID)))
    return candidates.find((p) => fs.existsSync(p)) ?? candidates[0]
  }
  if (process.platform === 'win32') {
    const workshopSuffix = path.join('Steam', 'steamapps', 'workshop', 'content', String(WE_APP_ID))
    const candidates = [
      path.join('C:', 'Program Files (x86)', workshopSuffix),
      path.join('C:', 'Program Files', workshopSuffix),
      path.join('C:', 'SteamLibrary', 'steamapps', 'workshop', 'content', String(WE_APP_ID)),
      path.join(os.homedir(), 'AppData', 'Local', workshopSuffix)
    ]
    return candidates.find((p) => fs.existsSync(p)) ?? candidates[0]
  }
  return path.join(
    home,
    'Library',
    'Application Support',
    'Steam',
    'steamapps',
    'workshop',
    'content',
    String(WE_APP_ID)
  )
}

export function getDataPath(): string {
  return app.getPath('userData')
}

export function getPreviewCachePath(): string {
  return path.join(getDataPath(), 'preview-cache')
}

export function getLwePrebuiltDir(): string {
  return path.join(dataHome(), 'linux-wallpaperengine-kde')
}

export function getLweManifestPath(): string {
  return path.join(getDataPath(), 'lwe-install-manifest.json')
}

export function getThumbnailsPath(): string {
  return path.join(getDataPath(), 'thumbnails')
}
