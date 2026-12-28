import { BrowserWindow, dialog, type MessageBoxOptions, type MessageBoxReturnValue } from 'electron'
import * as fs from 'fs'
import * as path from 'path'
import type { WallpaperMeta } from '@shared/types'
import { t } from '../i18n'
import { presetBaseDir, presetDependency, readProjectJsonSync } from '../utils/projectJson'
import { getWorkshopPath } from '../utils/paths'
import { WorkshopLockedError } from '../utils/workshopLockState'

type DependencyInstaller = (dependencyId: string) => Promise<boolean>
type DependencyCopier = (dependencyId: string, from: string, to: string) => Promise<void>

let installer: DependencyInstaller | null = null
let copier: DependencyCopier | null = null

const alreadyAsked = new Set<string>()

export function setDependencyInstaller(install: DependencyInstaller, copy: DependencyCopier): void {
  installer = install
  copier = copy
}

interface MissingDependency {
  id: string
  baseDir: string
}

function getMissingDependency(wallpaper: WallpaperMeta): MissingDependency | null {
  if (!wallpaper.localPath) return null

  const project = readProjectJsonSync(wallpaper.localPath)
  const id = project && presetDependency(project)
  const baseDir = project && presetBaseDir(wallpaper.localPath, project)
  return id && baseDir && !fs.existsSync(path.join(baseDir, 'project.json')) ? { id, baseDir } : null
}

function ask(options: MessageBoxOptions): Promise<MessageBoxReturnValue> {
  const parent = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  return parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options)
}

// a preset in a library or backup folder: Steam only ever installs its base in the Workshop folder
async function askToCopy({ id, baseDir }: MissingDependency, installedDir: string, title: string): Promise<void> {
  const notApplied = t('dependency.notApplied', { title, id })
  // whatever is there without a project.json is not ours to replace
  if (!copier || fs.existsSync(baseDir)) throw new Error(notApplied)
  const { response } = await ask({
    type: 'warning',
    title: t('dependency.title'),
    message: t('dependency.copyMessage', { title, id }),
    detail: t('dependency.copyDetail', { folder: path.dirname(baseDir) }),
    buttons: [t('dependency.copy'), t('dependency.applyAnyway'), t('common.cancel')],
    defaultId: 0,
    cancelId: 2
  })
  if (response === 0) await copier(id, installedDir, baseDir)
  else if (response === 2) throw new Error(notApplied)
}

// throws unless the wallpaper can go ahead, since after "Install now" the download has only just started
export async function ensureDependencyInstalled(
  wallpaper: WallpaperMeta,
  mode: 'always' | 'once' | 'never' = 'always'
): Promise<void> {
  const missing = getMissingDependency(wallpaper)
  if (!missing) return
  const dependencyId = missing.id

  const title = wallpaper.title || wallpaper.id

  // 'never' is the startup restore, which must not open a dialog
  if (mode === 'never' || (mode === 'once' && alreadyAsked.has(dependencyId))) {
    throw new Error(t('dependency.skipped', { title, id: dependencyId }))
  }
  alreadyAsked.add(dependencyId)

  const installedDir = path.join(getWorkshopPath(), dependencyId)
  if (fs.existsSync(path.join(installedDir, 'project.json'))) {
    await askToCopy(missing, installedDir, title)
    return
  }

  const { response } = await ask({
    type: 'warning',
    title: t('dependency.title'),
    message: t('dependency.message', { title }),
    detail: `${t('dependency.detail', { id: dependencyId })}\n\n${t('dependency.question')}`,
    buttons: [t('dependency.install'), t('dependency.applyAnyway'), t('common.cancel')],
    defaultId: 0,
    cancelId: 2
  })

  if (response === 1) return

  if (response === 0) {
    if (!installer) throw new Error(t('dependency.notReady', { id: dependencyId }))
    try {
      if (await installer(dependencyId)) return
    } catch (err) {
      if (err instanceof WorkshopLockedError) throw err
      throw new Error(t('dependency.subscribeFailed', { id: dependencyId, error: (err as Error).message }), { cause: err })
    }
    throw new Error(t('dependency.downloading', { id: dependencyId, title }))
  }

  throw new Error(t('dependency.notApplied', { title, id: dependencyId }))
}
