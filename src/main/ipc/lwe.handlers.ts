import { BrowserWindow, ipcMain } from 'electron'
import { IpcChannels } from '@shared/ipc-channels'
import { getLweStatus } from '../services/lwe-binary'
import { detectDistro, installLweDeps } from '../services/lwe-deps'
import { installLwe, uninstallLwe } from '../services/lwe-install'
import { listInputFiles } from '../services/lwe-instances'
import { supports } from '../services/lwe-features'
import { hotswapLweSettings, type HotswapOptions } from '../services/lwe-hotswap'
import { listLweObjects, listLweProperties, listLweAudioObjects, listLweEffects, listLweFonts, listAudioInputs } from '../services/lwe-list'
import { getPrebuiltTarget, installLwePrebuilt } from '../services/lwe-prebuilt.service'
import { installLibnode, libnodeNeeded } from '../services/lwe-libnode.service'
import { addUserFonts, listUserFonts, removeUserFont } from '../services/fonts.service'
import { killAllEngines } from '../services/kill-all.service'
import { getWallpaper } from '../services/library-store'
import { liveFpsOf } from '../services/wallpaper.service'
import { refreshEngineUpdate } from '../services/update.service'
import { getConnectedScreens, getMirroredScreens } from '../utils/platform'
import { listDesktopApplications } from '../services/shortcuts.service'
import { wallpaperVideoDuration } from '../utils/video'
import { wallpaperStamp } from '../services/wallpaper-stamp'
import { pickFiles, pickOne } from '../utils/dialogs'
import { t } from '../i18n'
import { withPropertyLayout } from '../services/property-layout'

function handleList<T>(channel: string, name: string, list: (wallpaperPath: string) => Promise<T[]>): void {
  ipcMain.handle(channel, async (_e, wallpaperPath: string) => {
    try {
      return await list(wallpaperPath)
    } catch (err) {
      console.warn(`[LWE] ${name} failed for`, wallpaperPath, ':', (err as Error).message)
      return []
    }
  })
}

export function registerLweHandlers(win: BrowserWindow): void {
  ipcMain.handle(IpcChannels.LWE_STATUS, () => {
    return getLweStatus()
  })

  ipcMain.handle(IpcChannels.LWE_DETECT_DISTRO, () => {
    return detectDistro()
  })

  ipcMain.handle(IpcChannels.LWE_INSTALL_DEPS, async () => {
    return { ok: await installLweDeps(win) }
  })

  ipcMain.handle(IpcChannels.LWE_LIST_AUDIO_INPUTS, async () => {
    try {
      return await listAudioInputs()
    } catch (err) {
      console.warn('[LWE] list-audio-inputs failed:', (err as Error).message)
      return []
    }
  })

  ipcMain.handle(IpcChannels.FONTS_LIST, () => listUserFonts())

  ipcMain.handle(IpcChannels.FONTS_ADD, async () => {
    const filePaths = await pickFiles(
      {
        properties: ['openFile', 'multiSelections'],
        title: t('dialog.pickFonts'),
        filters: [{ name: t('dialog.fontFiles'), extensions: ['ttf', 'otf', 'ttc', 'otc'] }]
      },
      win
    )
    if (filePaths.length === 0) return { added: [], rejected: [], fonts: listUserFonts() }
    return { ...addUserFonts(filePaths), fonts: listUserFonts() }
  })

  ipcMain.handle(IpcChannels.FONTS_REMOVE, (_e, name: string) => {
    removeUserFont(name)
    return listUserFonts()
  })

  ipcMain.handle(IpcChannels.LWE_LIBNODE_NEEDED, () => libnodeNeeded())

  ipcMain.handle(IpcChannels.LWE_INSTALL_LIBNODE, async () => {
    return { ok: await installLibnode(win) }
  })

  ipcMain.handle(IpcChannels.LWE_INSTALL, async () => {
    await installLwe(win)
    refreshEngineUpdate()
    return getLweStatus()
  })

  ipcMain.handle(IpcChannels.LWE_PREBUILT_TARGET, () => getPrebuiltTarget())

  ipcMain.handle(IpcChannels.LWE_INSTALL_PREBUILT, async (_e, tag?: string) => {
    if (tag !== undefined && typeof tag !== 'string') throw new Error('The version has to be a release tag.')
    await installLwePrebuilt(win, tag)
    refreshEngineUpdate()
    return getLweStatus()
  })

  ipcMain.handle(IpcChannels.LWE_UNINSTALL, async () => {
    const result = await uninstallLwe()
    refreshEngineUpdate()
    return result
  })

  ipcMain.handle(IpcChannels.LWE_KILL_ALL, () => killAllEngines())

  ipcMain.handle(IpcChannels.LWE_HOTSWAP_SETTINGS, async (_e, options: HotswapOptions, wallpaperPath?: string, fpsOfId?: string) => {
    const wallpaper = fpsOfId ? getWallpaper(fpsOfId) : null
    if (!wallpaper) return { ok: await hotswapLweSettings(options, { wallpaperPath }) }
    const fps = await liveFpsOf(wallpaper)
    return { ok: fps !== null && (await hotswapLweSettings({ ...options, fps }, { wallpaperPath })) }
  })

  ipcMain.handle(IpcChannels.LWE_LIST_SCREENS, () => {
    return getConnectedScreens()
  })

  ipcMain.handle(IpcChannels.LWE_MIRRORED_SCREENS, () => getMirroredScreens())

  ipcMain.handle(IpcChannels.LWE_SPAN_SUPPORTED, () => supports('span'))

  ipcMain.handle(IpcChannels.LWE_INPUT_FILES, () => listInputFiles(getConnectedScreens()))

  ipcMain.handle(IpcChannels.LWE_LIST_APPLICATIONS, () => listDesktopApplications())

  ipcMain.handle(IpcChannels.LWE_WALLPAPER_STAMP, (_e, wallpaperPath: string) => wallpaperStamp(wallpaperPath))

  ipcMain.handle(IpcChannels.LWE_VIDEO_DURATION, async (_e, wallpaperPath: string, projectFile?: string) => {
    return (await wallpaperVideoDuration(wallpaperPath, projectFile)) ?? null
  })

  ipcMain.handle(IpcChannels.LWE_PICK_SHORTCUT_PATH, async (_e, kind: 'file' | 'directory') => {
    return pickOne(
      {
        properties: [kind === 'directory' ? 'openDirectory' : 'openFile'],
        title: kind === 'directory' ? t('dialog.pickShortcutFolder') : t('dialog.pickShortcutFile')
      },
      win
    )
  })

  handleList(IpcChannels.LWE_LIST_FONTS, 'list-fonts', listLweFonts)
  handleList(IpcChannels.LWE_LIST_OBJECTS, 'list-objects', listLweObjects)
  handleList(IpcChannels.LWE_LIST_PROPERTIES, 'list-properties', async (wallpaperPath) => withPropertyLayout(wallpaperPath, await listLweProperties(wallpaperPath)))
  handleList(IpcChannels.LWE_LIST_AUDIO_OBJECTS, 'list-audio-objects', listLweAudioObjects)
  handleList(IpcChannels.LWE_LIST_EFFECTS, 'list-effects', listLweEffects)
}
