import { ipcMain, shell } from 'electron'
import { IpcChannels } from '@shared/ipc-channels'
import * as path from 'path'
import * as fs from 'fs'
import { isCommandAvailable } from '../utils/platform'
import { spawnDetached } from '../utils/spawnDetached'
import { externalTarget, isSafeExternalUrl } from '../utils/urlPolicy'
import { getSteamBlocked } from '../services/config.service'
import { t } from '../i18n'

async function openWithDefault(target: string): Promise<{ ok: boolean; error?: string }> {
  const error = await shell.openPath(target)
  return { ok: !error, error: error || undefined }
}

export function registerShellHandlers(): void {
  ipcMain.handle(IpcChannels.SHELL_OPEN_WITH_DEFAULT, async (_e, filePath: string) => {
    const resolved = path.resolve(filePath)
    if (!fs.existsSync(resolved)) return { ok: false, error: 'File not found' }
    return openWithDefault(resolved)
  })

  ipcMain.handle(IpcChannels.SHELL_OPEN_PATH, async (_e, targetPath: string) => {
    if (typeof targetPath !== 'string' || !targetPath) return { ok: false, error: 'Path not found' }
    const resolved = path.resolve(targetPath)
    if (!fs.existsSync(resolved)) return { ok: false, error: 'Path not found' }
    return openWithDefault(resolved)
  })

  ipcMain.handle(IpcChannels.SHELL_OPEN_PATHS, async (_e, targetPaths: string[]) => {
    const resolved = [...new Set(targetPaths.map((p) => path.resolve(p)))].filter((p) =>
      fs.existsSync(p)
    )
    if (resolved.length === 0) return { ok: false, error: 'No valid paths' }
    if (resolved.length === 1) return openWithDefault(resolved[0])

    const tabbedFileManager = ['dolphin', 'nautilus'].find(isCommandAvailable)
    if (tabbedFileManager) {
      spawnDetached(tabbedFileManager, resolved, { stdio: 'ignore' }).unref()
      return { ok: true }
    }

    for (const p of resolved) {
      await shell.openPath(p)
    }
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.SHELL_OPEN_EXTERNAL, async (_e, url: string) => {
    // web links and steam:// only, the opener would run whatever scheme handler a URL names
    if (!isSafeExternalUrl(url)) return { ok: false, error: 'This kind of link is not opened' }
    const target = externalTarget(url, getSteamBlocked())
    if (!target) return { ok: false, error: t('steam.blocked') }
    try {
      await shell.openExternal(target)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })
}
