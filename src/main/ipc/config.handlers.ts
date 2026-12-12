import { ipcMain } from 'electron'
import { IpcChannels } from '@shared/ipc-channels'
import * as path from 'path'
import type { DisplayMode, EngineFlagPreset, EngineFlags, ExtraLibrary, LedSettings, LoaderSettings, SteamIdentity } from '@shared/types'
import { BUILT_IN_PRESETS } from '@shared/engineFlags'
import { isTranslucent, type Appearance } from '@shared/appearance'
import type { CardBorders } from '@shared/cardBorders'
import type { CardBadges } from '@shared/cardBadges'
import { applyLiveAppearance, getLaunchAppearance, isAppearanceRestartNeeded } from '../services/appearance.service'
import {
  getConfiguredWorkshopPath,
  setConfiguredWorkshopPath,
  isWorkshopPathConfigured,
  getExtraLibraries,
  setExtraLibraries,
  getDefaultFps,
  setDefaultFps,
  getRecommendedFpsEnabled,
  setRecommendedFpsEnabled,
  getRecommendedWebFpsEnabled,
  setRecommendedWebFpsEnabled,
  getLweRepoUrl,
  getLweRepoBranch,
  setLweRepo,
  getLweCmakeArgs,
  setLweCmakeArgs,
  createFreshConfig,
  getConfiguredBackupPath,
  setConfiguredBackupPath,
  isBackupPathConfigured,
  getAutoUnsubscribeAfterBackup,
  setAutoUnsubscribeAfterBackup,
  getTrayEnabled,
  setTrayEnabled,
  getAutostartEnabled,
  getAutostartMinimized,
  setAutostart,
  getAutostartPlaylistId,
  setAutostartPlaylistId,
  getKillLweOnQuit,
  setKillLweOnQuit,
  getSkipPlaylistResume,
  setSkipPlaylistResume,
  getPauseWallpaperWithPlaylist,
  setPauseWallpaperWithPlaylist,
  getFreshProcessOnPathChange,
  setFreshProcessOnPathChange,
  getStopPlaylistsOnKillAll,
  setStopPlaylistsOnKillAll,
  getForgetOnKillAll,
  setForgetOnKillAll,
  getCardBorders,
  getCardBadges,
  getAppearance,
  setAppearance,
  getLanguagePreference,
  setLanguagePreference,
  setCardBorders,
  setCardBadges,
  getAudioScreen,
  setAudioScreen,
  getAmbientVolume,
  setAmbientVolume,
  getDefaultAudioSensitivity,
  setDefaultAudioSensitivity,
  getDefaultWallpaperVolume,
  setDefaultWallpaperVolume,
  getDisablePuppetAnimation,
  setDisablePuppetAnimation,
  getScriptLimits,
  setScriptLimits,
  getLeds,
  setLeds,
  getFullscreenPauseIgnore,
  setFullscreenPauseIgnore,
  getLoader,
  setLoader,
  getDisableAnimations,
  getSteamIdentity,
  setSteamIdentity,
  getIgnoredCreators,
  ignoreCreator,
  unignoreCreator,
  getGlobalEngineFlags,
  setGlobalEngineFlags,
  getEngineFlagPresets,
  setEngineFlagPresets,
  getDisplayMode,
  getDisabledScreens,
  setDisabledScreens,
  getPlayScreenDefault,
  setPlayScreenDefault,
  getSplitScreens,
  setDisplayMode,
  resetEngineSettings,
  DEFAULT_DISPLAY_MODE
} from '../services/config.service'
import { pushDefaultVolume, pushGlobalEngineFlags, resetDisplays } from '../services/display.service'
import { hotswapLweSettings } from '../services/lwe-hotswap'
import { syncEnginePause } from '../services/playlist-pause.service'
import { restoreVolume, stopPlaylist } from '../services/playlist-player.service'
import { getDefaultWorkshopPath } from '../utils/paths'
import { detectDesktopEnv } from '../utils/platform'
import { DEFAULT_LWE_REPO } from '@shared/constants'
import { restartWatcher } from '../services/watcher.service'
import { importWeConfig } from '../services/playlist-transfer.service'
import { createTray, destroyTray, refreshTray } from '../services/tray.service'
import { t, uiLanguage } from '../i18n'
import type { LanguagePreference } from '@shared/i18n'
import { onWorkshopPathChanged } from '../services/workshop-lock.service'
import { getCompositorAutostartLine, isAutostartSupported, setAutostartEnabled } from '../services/autostart.service'
import { pickOne } from '../utils/dialogs'

async function switchDisplayMode(mode: DisplayMode): Promise<void> {
  if (mode === getDisplayMode()) return
  stopPlaylist()
  await resetDisplays()
  setDisplayMode(mode)
}

export function registerConfigHandlers(): void {
  ipcMain.handle(IpcChannels.CONFIG_GET, () => ({
    workshopPath: getConfiguredWorkshopPath(),
    defaultWorkshopPath: getDefaultWorkshopPath(),
    extraLibraries: getExtraLibraries(),
    isConfigured: isWorkshopPathConfigured(),
    defaultFps: getDefaultFps(),
    recommendedFpsEnabled: getRecommendedFpsEnabled(),
    recommendedWebFpsEnabled: getRecommendedWebFpsEnabled(),
    lweRepoUrl: getLweRepoUrl(),
    lweRepoBranch: getLweRepoBranch(),
    lweCmakeArgs: getLweCmakeArgs(),
    defaultLweRepoUrl: DEFAULT_LWE_REPO,
    backupPath: getConfiguredBackupPath(),
    isBackupConfigured: isBackupPathConfigured(),
    autoUnsubscribeAfterBackup: getAutoUnsubscribeAfterBackup(),
    trayEnabled: getTrayEnabled(),
    autostartSupported: isAutostartSupported(),
    autostartCompositorLine: getCompositorAutostartLine(),
    autostartEnabled: getAutostartEnabled(),
    autostartMinimized: getAutostartMinimized(),
    autostartPlaylistId: getAutostartPlaylistId(),
    killLweOnQuit: getKillLweOnQuit(),
    skipPlaylistResume: getSkipPlaylistResume(),
    pauseWallpaperWithPlaylist: getPauseWallpaperWithPlaylist(),
    freshProcessOnPathChange: getFreshProcessOnPathChange(),
    stopPlaylistsOnKillAll: getStopPlaylistsOnKillAll(),
    forgetOnKillAll: getForgetOnKillAll(),
    cardBorders: getCardBorders(),
    cardBadges: getCardBadges(),
    audioScreen: getAudioScreen(),
    ambientVolume: getAmbientVolume(),
    defaultWallpaperVolume: getDefaultWallpaperVolume(),
    defaultAudioSensitivity: getDefaultAudioSensitivity(),
    disablePuppetAnimation: getDisablePuppetAnimation(),
    scriptLimits: getScriptLimits(),
    leds: getLeds(),
    fullscreenPauseIgnore: getFullscreenPauseIgnore(),
    loader: getLoader(),
    disableAnimations: getDisableAnimations(),
    steamIdentity: getSteamIdentity(),
    ignoredCreators: getIgnoredCreators(),
    engineFlags: getGlobalEngineFlags(),
    engineFlagPresets: [...BUILT_IN_PRESETS, ...getEngineFlagPresets()],
    displayMode: getDisplayMode(),
    disabledScreens: getDisabledScreens(),
    playScreenDefault: getPlayScreenDefault(),
    splitScreens: getSplitScreens(),
    appearance: getAppearance(),
    language: getLanguagePreference(),
    uiLanguage: uiLanguage(),
    appearanceRestartNeeded: isAppearanceRestartNeeded(),
    windowTranslucent: isTranslucent(getLaunchAppearance()),
    desktopEnv: detectDesktopEnv()
  }))

  ipcMain.handle(IpcChannels.CONFIG_GET_AUTOSTART_SUPPORTED, () => isAutostartSupported())

  ipcMain.handle(IpcChannels.CONFIG_SET_TRAY_ENABLED, (_e, enabled: boolean) => {
    setTrayEnabled(enabled)
    if (enabled) createTray()
    else destroyTray()
    return { ok: true }
  })

  ipcMain.handle(
    IpcChannels.CONFIG_SET_AUTOSTART,
    (_e, enabled: boolean, minimized: boolean, playlistId: string | null) => {
      setAutostart(enabled, minimized)
      setAutostartPlaylistId(playlistId)
      setAutostartEnabled(enabled, minimized)
      return { ok: true }
    }
  )

  ipcMain.handle(IpcChannels.CONFIG_SET_KILL_LWE_ON_QUIT, (_e, enabled: boolean) => {
    setKillLweOnQuit(enabled)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_SKIP_PLAYLIST_RESUME, (_e, enabled: boolean) => {
    setSkipPlaylistResume(enabled)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_PAUSE_WALLPAPER_WITH_PLAYLIST, (_e, enabled: boolean) => {
    setPauseWallpaperWithPlaylist(enabled)
    syncEnginePause()
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_FRESH_PROCESS_ON_PATH_CHANGE, (_e, enabled: boolean) => {
    setFreshProcessOnPathChange(enabled)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_STOP_PLAYLISTS_ON_KILL_ALL, (_e, enabled: boolean) => {
    setStopPlaylistsOnKillAll(enabled)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_FORGET_ON_KILL_ALL, (_e, enabled: boolean) => {
    setForgetOnKillAll(enabled)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_CARD_BORDERS, (_e, borders: CardBorders) => {
    return setCardBorders(borders)
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_CARD_BADGES, (_e, badges: CardBadges) => {
    return setCardBadges(badges)
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_APPEARANCE, (_e, appearance: Partial<Appearance>) => {
    const next = setAppearance(appearance)
    applyLiveAppearance(next)
    return next
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_LANGUAGE, (_e, language: LanguagePreference) => {
    setLanguagePreference(language)
    refreshTray()
    return uiLanguage()
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_STEAM_IDENTITY, (_e, identity: SteamIdentity) => {
    setSteamIdentity(identity)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_IGNORE_CREATOR, (_e, steamId: string) => {
    ignoreCreator(steamId)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_UNIGNORE_CREATOR, (_e, steamId: string) => {
    unignoreCreator(steamId)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_BACKUP_PATH, (_e, newPath: string) => {
    setConfiguredBackupPath(newPath)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_AUTO_UNSUBSCRIBE, (_e, enabled: boolean) => {
    setAutoUnsubscribeAfterBackup(enabled)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_DEFAULT_FPS, (_e, fps: number | null) => {
    setDefaultFps(fps)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_RECOMMENDED_FPS, (_e, enabled: boolean) => {
    setRecommendedFpsEnabled(enabled)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_RECOMMENDED_WEB_FPS, (_e, enabled: boolean) => {
    setRecommendedWebFpsEnabled(enabled)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_AUDIO_SCREEN, (_e, screen: string | null) => {
    setAudioScreen(screen)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_AMBIENT_VOLUME, (_e, volume: number | null) => {
    setAmbientVolume(volume)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_DEFAULT_WALLPAPER_VOLUME, async (_e, volume: number) => {
    if (typeof volume !== 'number' || !Number.isFinite(volume)) return { ok: false }
    const level = Math.min(128, Math.max(0, Math.round(volume)))
    setDefaultWallpaperVolume(level)
    await pushDefaultVolume(level, restoreVolume)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_DEFAULT_AUDIO_SENSITIVITY, (_e, multiplier: number) => {
    setDefaultAudioSensitivity(multiplier)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_DISABLE_PUPPET_ANIMATION, (_e, disabled: boolean) => {
    setDisablePuppetAnimation(disabled)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_SCRIPT_LIMITS, (_e, enabled: boolean) => {
    setScriptLimits(enabled)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_LOADER, (_e, loader: LoaderSettings) => {
    setLoader(loader)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_LEDS, (_e, leds: LedSettings) => {
    setLeds(leds)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_FULLSCREEN_PAUSE_IGNORE, (_e, ids: string[]) => {
    setFullscreenPauseIgnore(Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [])
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_ENGINE_FLAGS, async (_e, flags: EngineFlags) => {
    const before = getGlobalEngineFlags()
    setGlobalEngineFlags(flags)
    await pushGlobalEngineFlags(before, flags)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_ENGINE_PRESETS, (_e, presets: EngineFlagPreset[]) => {
    setEngineFlagPresets(presets)
    return { ok: true }
  })

  // what was on which screen means nothing in the other mode, so everything starts over
  ipcMain.handle(IpcChannels.CONFIG_SET_DISPLAY_MODE, async (_e, mode: DisplayMode) => {
    await switchDisplayMode(mode)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_RESET_ENGINE_SETTINGS, async () => {
    const flagsBefore = getGlobalEngineFlags()
    await switchDisplayMode(DEFAULT_DISPLAY_MODE)
    resetEngineSettings()
    await pushGlobalEngineFlags(flagsBefore, getGlobalEngineFlags())
    // ambient volume has no "unset" to send, it applies on the next start
    await hotswapLweSettings({ audioScreen: '', audioSensitivity: { '*': getDefaultAudioSensitivity() } })
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_DISABLED_SCREENS, (_e, screens: string[]) => {
    setDisabledScreens(screens.filter((s) => typeof s === 'string'))
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_PLAY_SCREEN_DEFAULT, (_e, screen: string | null) => {
    setPlayScreenDefault(typeof screen === 'string' && screen ? screen : null)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_LWE_REPO, (_e, url: string | null, branch: string | null) => {
    setLweRepo(url, branch)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_LWE_CMAKE_ARGS, (_e, args: string | null) => {
    setLweCmakeArgs(args)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_WORKSHOP_PATH, (_e, newPath: string) => {
    setConfiguredWorkshopPath(newPath)
    restartWatcher()
    void onWorkshopPathChanged().catch((err: unknown) => { console.error('[WorkshopLock] Following the folder change failed:', err) })
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_EXTRA_LIBRARIES, (_e, libraries: ExtraLibrary[]) => {
    setExtraLibraries(
      libraries
        .map((l) => ({ path: l.path.trim(), name: l.name.trim() }))
        .filter((l) => l.path)
        .map((l) => ({ ...l, name: l.name || path.basename(l.path) || l.path }))
    )
    restartWatcher()
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_PICK_FOLDER, async (_e, title?: string) => {
    return pickOne({
      properties: ['openDirectory'],
      title: title ?? t('dialog.pickWorkshopFolder')
    })
  })

  ipcMain.handle(IpcChannels.CONFIG_PICK_FILE, async () => {
    return pickOne({
      properties: ['openFile'],
      title: t('dialog.pickConfig'),
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
  })

  ipcMain.handle(IpcChannels.CONFIG_IMPORT_WE, (_e, sourcePath: string) => importWeConfig(sourcePath))

  ipcMain.handle(IpcChannels.CONFIG_CREATE_FRESH, () => {
    const destPath = createFreshConfig()
    return { configPath: destPath }
  })
}
