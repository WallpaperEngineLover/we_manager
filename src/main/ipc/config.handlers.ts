import { ipcMain } from 'electron'
import { IpcChannels } from '@shared/ipc-channels'
import * as path from 'path'
import type { DisplayMode, EngineFlags, ExtraLibrary, LedDeviceList, LedSettings } from '@shared/types'
import { BUILT_IN_PRESETS } from '@shared/engineFlags'
import { isTranslucent, type Appearance } from '@shared/appearance'
import type { CardBorders } from '@shared/cardBorders'
import type { CardBadges } from '@shared/cardBadges'
import { applyLiveAppearance, getLaunchAppearance, isAppearanceRestartNeeded } from '../services/appearance.service'
import {
  getConfiguredWorkshopPath,
  setConfiguredWorkshopPath,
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
  getSteamIdentity,
  setSteamIdentity,
  getSteamBlocked,
  setSteamBlocked,
  getKeepVotes,
  setKeepVotes,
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
import { pushToEngines, resetDisplays } from '../services/display.service'
import { syncEnginePause } from '../services/playlist-pause.service'
import { stopPlaylist } from '../services/playlist-player.service'
import { sendToRenderer } from '../utils/notifyWindow'
import { supports } from '../services/lwe-features'
import { validLedServer } from '@shared/leds'
import { listOpenRgbDevices } from '../services/openrgb'
import { getLedEffectStatus, ledSettingsChanged } from '../services/led-effect.service'
import { applySteamBlock, isSteamRunning } from '../services/steam.service'
import { getDefaultWorkshopPath } from '../utils/paths'
import { detectDesktopEnv, detectDisplayServer } from '../utils/platform'
import { DEFAULT_LWE_REPO } from '@shared/constants'
import { chosenBackupFolder, chosenLibraries, chosenWorkshopFolder } from '../services/folder-choice'
import { restartWatcher } from '../services/watcher.service'
import { importWeConfig } from '../services/playlist-transfer.service'
import { createTray, destroyTray, refreshTray } from '../services/tray.service'
import { t, uiLanguage } from '../i18n'
import type { LanguagePreference } from '@shared/i18n'
import { onWorkshopPathChanged } from '../services/workshop-lock.service'
import { getCompositorAutostartLine, isAutostartSupported, setAutostartEnabled } from '../services/autostart.service'
import { pickOne } from '../utils/dialogs'
import { clamp } from '@shared/math'

async function switchDisplayMode(mode: DisplayMode): Promise<void> {
  if (mode === getDisplayMode()) return
  stopPlaylist()
  await resetDisplays()
  setDisplayMode(mode)
}

function handleSetter<T>(channel: string, set: (value: T) => void): void {
  ipcMain.handle(channel, (_e, value: T) => {
    set(value)
    return { ok: true }
  })
}

function handleFpsSetter<T>(channel: string, set: (value: T) => void): void {
  ipcMain.handle(channel, async (_e, value: T) => {
    set(value)
    await pushToEngines({ fps: true })
    return { ok: true }
  })
}

const fpsLimits = (): string => [getDefaultFps(), getRecommendedFpsEnabled(), getRecommendedWebFpsEnabled()].join()

export function registerConfigHandlers(): void {
  ipcMain.handle(IpcChannels.CONFIG_GET, () => ({
    workshopPath: getConfiguredWorkshopPath(),
    defaultWorkshopPath: getDefaultWorkshopPath(),
    extraLibraries: getExtraLibraries(),
    defaultFps: getDefaultFps(),
    recommendedFpsEnabled: getRecommendedFpsEnabled(),
    recommendedWebFpsEnabled: getRecommendedWebFpsEnabled(),
    lweRepoUrl: getLweRepoUrl(),
    lweRepoBranch: getLweRepoBranch(),
    lweCmakeArgs: getLweCmakeArgs(),
    defaultLweRepoUrl: DEFAULT_LWE_REPO,
    backupPath: getConfiguredBackupPath(),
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
    steamIdentity: getSteamIdentity(),
    steamBlocked: getSteamBlocked(),
    keepVotes: getKeepVotes(),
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
    desktopEnv: detectDesktopEnv(),
    displayServer: detectDisplayServer()
  }))

  handleSetter(IpcChannels.CONFIG_SET_KILL_LWE_ON_QUIT, setKillLweOnQuit)
  handleSetter(IpcChannels.CONFIG_SET_SKIP_PLAYLIST_RESUME, setSkipPlaylistResume)
  handleSetter(IpcChannels.CONFIG_SET_FRESH_PROCESS_ON_PATH_CHANGE, setFreshProcessOnPathChange)
  handleSetter(IpcChannels.CONFIG_SET_STOP_PLAYLISTS_ON_KILL_ALL, setStopPlaylistsOnKillAll)
  handleSetter(IpcChannels.CONFIG_SET_FORGET_ON_KILL_ALL, setForgetOnKillAll)
  handleSetter(IpcChannels.CONFIG_SET_STEAM_IDENTITY, setSteamIdentity)
  handleSetter(IpcChannels.CONFIG_IGNORE_CREATOR, ignoreCreator)
  handleSetter(IpcChannels.CONFIG_UNIGNORE_CREATOR, unignoreCreator)
  handleSetter(IpcChannels.CONFIG_SET_AUTO_UNSUBSCRIBE, setAutoUnsubscribeAfterBackup)
  handleFpsSetter(IpcChannels.CONFIG_SET_DEFAULT_FPS, setDefaultFps)
  handleFpsSetter(IpcChannels.CONFIG_SET_RECOMMENDED_FPS, setRecommendedFpsEnabled)
  handleFpsSetter(IpcChannels.CONFIG_SET_RECOMMENDED_WEB_FPS, setRecommendedWebFpsEnabled)
  handleSetter(IpcChannels.CONFIG_SET_AUDIO_SCREEN, setAudioScreen)
  handleSetter(IpcChannels.CONFIG_SET_AMBIENT_VOLUME, setAmbientVolume)
  handleSetter(IpcChannels.CONFIG_SET_DEFAULT_AUDIO_SENSITIVITY, setDefaultAudioSensitivity)
  handleSetter(IpcChannels.CONFIG_SET_DISABLE_PUPPET_ANIMATION, setDisablePuppetAnimation)
  handleSetter(IpcChannels.CONFIG_SET_SCRIPT_LIMITS, setScriptLimits)
  handleSetter(IpcChannels.CONFIG_SET_LOADER, setLoader)
  handleSetter(IpcChannels.CONFIG_SET_ENGINE_PRESETS, setEngineFlagPresets)
  handleSetter(IpcChannels.CONFIG_SET_LWE_CMAKE_ARGS, setLweCmakeArgs)

  ipcMain.handle(IpcChannels.CONFIG_SET_TRAY_ENABLED, (_e, enabled: boolean) => {
    setTrayEnabled(enabled)
    if (enabled) createTray()
    else destroyTray()
    return { ok: true }
  })

  ipcMain.handle(
    IpcChannels.CONFIG_SET_AUTOSTART,
    (_e, enabled: boolean, minimized: boolean, playlistId: string | null) => {
      setAutostartPlaylistId(playlistId)
      if (enabled === getAutostartEnabled() && minimized === getAutostartMinimized()) return { ok: true }
      // the entry first: when it cannot be written the setting stays as it was
      setAutostartEnabled(enabled, minimized)
      setAutostart(enabled, minimized)
      return { ok: true }
    }
  )

  ipcMain.handle(IpcChannels.CONFIG_SET_PAUSE_WALLPAPER_WITH_PLAYLIST, (_e, enabled: boolean) => {
    setPauseWallpaperWithPlaylist(enabled)
    syncEnginePause()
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

  ipcMain.handle(IpcChannels.CONFIG_SET_KEEP_VOTES, (_e, keep: boolean) => {
    setKeepVotes(keep === true)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_STEAM_BLOCKED, (_e, blocked: boolean) => {
    setSteamBlocked(blocked === true)
    applySteamBlock()
    sendToRenderer(IpcChannels.EVENT_STEAM_STATUS, isSteamRunning())
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_LIST_LED_DEVICES, async (_e, server: string): Promise<LedDeviceList> => ({
    names: await listOpenRgbDevices(validLedServer(String(server))),
    supported: supports('ledsDevices')
  }))

  ipcMain.handle(IpcChannels.CONFIG_SET_DEFAULT_WALLPAPER_VOLUME, async (_e, volume: number) => {
    if (typeof volume !== 'number' || !Number.isFinite(volume)) return { ok: false }
    const level = clamp(Math.round(volume), 0, 128)
    setDefaultWallpaperVolume(level)
    await pushToEngines({ volume: level })
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_LEDS, (_e, leds: LedSettings) => {
    setLeds(leds)
    ledSettingsChanged()
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_LED_EFFECT_STATUS, () => getLedEffectStatus())

  ipcMain.handle(IpcChannels.CONFIG_SET_FULLSCREEN_PAUSE_IGNORE, (_e, ids: string[]) => {
    setFullscreenPauseIgnore(Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [])
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_ENGINE_FLAGS, async (_e, flags: EngineFlags) => {
    const before = getGlobalEngineFlags()
    setGlobalEngineFlags(flags)
    await pushToEngines({ flags: { before, after: flags } })
    return { ok: true }
  })

  // what was on which screen means nothing in the other mode, so everything starts over
  ipcMain.handle(IpcChannels.CONFIG_SET_DISPLAY_MODE, async (_e, mode: DisplayMode) => {
    await switchDisplayMode(mode)
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_RESET_ENGINE_SETTINGS, async () => {
    const flagsBefore = getGlobalEngineFlags()
    const volumeBefore = getDefaultWallpaperVolume()
    const fpsBefore = fpsLimits()
    await switchDisplayMode(DEFAULT_DISPLAY_MODE)
    resetEngineSettings()
    ledSettingsChanged()
    const volume = getDefaultWallpaperVolume()
    // ambient volume has no "unset" to send, it applies on the next start
    await pushToEngines({
      flags: { before: flagsBefore, after: getGlobalEngineFlags() },
      volume: volume === volumeBefore ? undefined : volume,
      fps: fpsLimits() === fpsBefore ? undefined : true,
      everywhere: { audioScreen: '', audioSensitivity: { '*': getDefaultAudioSensitivity() } }
    })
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

  ipcMain.handle(IpcChannels.CONFIG_SET_BACKUP_PATH, async (_e, newPath: string) => {
    setConfiguredBackupPath(await chosenBackupFolder(newPath))
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_WORKSHOP_PATH, (_e, newPath: string) => {
    setConfiguredWorkshopPath(chosenWorkshopFolder(newPath))
    restartWatcher()
    void onWorkshopPathChanged().catch((err: unknown) => { console.error('[WorkshopLock] Following the folder change failed:', err) })
    return { ok: true }
  })

  ipcMain.handle(IpcChannels.CONFIG_SET_EXTRA_LIBRARIES, (_e, libraries: ExtraLibrary[]) => {
    const named = libraries
      .map((l) => ({ path: l.path.trim(), name: l.name.trim() }))
      .filter((l) => l.path)
      .map((l) => ({ ...l, name: l.name || path.basename(l.path) || l.path }))
    setExtraLibraries(chosenLibraries(named))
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
