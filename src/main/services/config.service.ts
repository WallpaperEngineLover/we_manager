import { openStore } from '../utils/safeStore'
import { writeFileAtomicSync } from '../utils/fsync'
import * as fs from 'fs'
import * as path from 'path'
import { app } from 'electron'
import { DEFAULT_ENGINE_VOLUME, WE_APP_ID } from '@shared/constants'
import { newWeConfig } from '@shared/weConfig'
import { normalizeAppearance, type Appearance } from '@shared/appearance'
import { normalizeCardBorders, type CardBorders } from '@shared/cardBorders'
import { normalizeCardBadges, type CardBadges } from '@shared/cardBadges'
import { normalizeLanguagePreference, type LanguagePreference } from '@shared/i18n'
import { normalizeUpdateChecks } from '@shared/updates'
import { normalizeHotkeys, type HotkeySettings } from '@shared/hotkeys'
import { DEFAULT_LEDS, normalizeLeds } from '@shared/leds'
import { DEFAULT_LOADER, normalizeLoader } from '@shared/loader'
import { DEFAULT_VIDEO_SETTINGS, normalizeVideoSettings, type VideoToolSettings } from '@shared/video-tools'
import type {
  DisplayMode,
  EngineFlagPreset,
  EngineFlags,
  ExtraLibrary,
  ScreenTarget,
  SplitScreen,
  SteamIdentity,
  LedSettings,
  LoaderSettings,
  UpdateChecks,
  UpdateTarget
} from '@shared/types'

interface AppConfig {
  workshopPath: string | null
  /** Plain strings are the old unnamed format */
  extraLibraryPaths: (string | ExtraLibrary)[]
  defaultFps: number | null
  lweRepoUrl: string | null
  lweRepoBranch: string | null
  lweCmakeArgs: string | null
  backupPath: string | null
  autoUnsubscribeAfterBackup: boolean
  workshopLock: boolean
  trayEnabled: boolean
  autostartEnabled: boolean
  autostartMinimized: boolean
  autostartPlaylistId: string | null
  killLweOnQuit: boolean
  skipPlaylistResume: boolean
  pauseWallpaperWithPlaylist: boolean
  freshProcessOnPathChange: boolean
  stopPlaylistsOnKillAll: boolean
  forgetOnKillAll: boolean
  videoTools: VideoToolSettings
  /** Legacy, only read to migrate into cardBorders */
  voteBorders: boolean
  cardBorders: CardBorders | null
  cardBadges: CardBadges | null
  recommendedFpsEnabled: boolean
  recommendedWebFpsEnabled: boolean
  audioScreen: string | null
  ambientVolume: number | null
  defaultWallpaperVolume: number
  defaultAudioSensitivity: number
  disablePuppetAnimation: boolean
  scriptLimits: boolean
  leds: LedSettings
  fullscreenPauseIgnore: string[]
  loader: LoaderSettings
  disableAnimations: boolean
  steamIdentity: SteamIdentity
  steamBlocked: boolean
  keepVotes: boolean
  ignoredCreators: string[]
  engineFlags: EngineFlags
  engineFlagPresets: EngineFlagPreset[]
  displayMode: DisplayMode
  disabledScreens: string[]
  playScreenDefault: ScreenTarget | null
  splitScreens: Record<string, SplitScreen>
  appearance: Appearance
  language: LanguagePreference
  updateChecks: UpdateChecks | null
  dismissedUpdates: Partial<Record<UpdateTarget, string>>
  hotkeys: HotkeySettings | null
}

export const DEFAULT_DISPLAY_MODE: DisplayMode = 'shared'

const store = openStore<AppConfig>({
  name: 'config',
  defaults: {
    workshopPath: null,
    extraLibraryPaths: [],
    defaultFps: null,
    recommendedFpsEnabled: false,
    recommendedWebFpsEnabled: true,
    lweRepoUrl: null,
    lweRepoBranch: null,
    lweCmakeArgs: null,
    backupPath: null,
    autoUnsubscribeAfterBackup: false,
    workshopLock: false,
    trayEnabled: false,
    autostartEnabled: false,
    autostartMinimized: false,
    autostartPlaylistId: null,
    killLweOnQuit: false,
    pauseWallpaperWithPlaylist: false,
    skipPlaylistResume: false,
    freshProcessOnPathChange: false,
    stopPlaylistsOnKillAll: false,
    forgetOnKillAll: false,
    videoTools: DEFAULT_VIDEO_SETTINGS,
    voteBorders: true,
    cardBorders: null,
    cardBadges: null,
    audioScreen: null,
    ambientVolume: null,
    defaultWallpaperVolume: DEFAULT_ENGINE_VOLUME,
    defaultAudioSensitivity: 1,
    disablePuppetAnimation: false,
    scriptLimits: false,
    leds: DEFAULT_LEDS,
    fullscreenPauseIgnore: [],
    loader: DEFAULT_LOADER,
    disableAnimations: false,
    steamIdentity: 'wallpaper-engine',
    steamBlocked: false,
    keepVotes: false,
    ignoredCreators: [],
    engineFlags: {},
    engineFlagPresets: [],
    displayMode: DEFAULT_DISPLAY_MODE,
    disabledScreens: [],
    playScreenDefault: null,
    splitScreens: {},
    appearance: normalizeAppearance(undefined),
    language: 'system',
    updateChecks: null,
    dismissedUpdates: {},
    hotkeys: null
  }
})

export function getConfiguredWorkshopPath(): string | null {
  return store.get('workshopPath')
}

export function setConfiguredWorkshopPath(p: string): void {
  store.set('workshopPath', p)
}

export function getExtraLibraries(): ExtraLibrary[] {
  return store
    .get('extraLibraryPaths')
    .map((entry) => (typeof entry === 'string' ? { path: entry, name: path.basename(entry) || entry } : entry))
}

export function setExtraLibraries(libraries: ExtraLibrary[]): void {
  store.set('extraLibraryPaths', libraries)
}

export function getConfiguredBackupPath(): string | null {
  return store.get('backupPath')
}

export function setConfiguredBackupPath(p: string): void {
  store.set('backupPath', p)
}

export function getAutoUnsubscribeAfterBackup(): boolean {
  return store.get('autoUnsubscribeAfterBackup')
}

export function setAutoUnsubscribeAfterBackup(enabled: boolean): void {
  store.set('autoUnsubscribeAfterBackup', enabled)
}

export function getWorkshopLockEnabled(): boolean {
  return store.get('workshopLock')
}

export function setWorkshopLockEnabled(enabled: boolean): void {
  store.set('workshopLock', enabled)
}

// kept apart from the settings so a reset settings file still remembers which folder we locked
const lockState = openStore<{ lockedPath: string }>({ name: 'workshop-lock-state', defaults: { lockedPath: '' } })

export function getWorkshopLockedPath(): string {
  return lockState.get('lockedPath')
}

export function setWorkshopLockedPath(folder: string): void {
  lockState.set('lockedPath', folder)
}

export function getTrayEnabled(): boolean {
  return store.get('trayEnabled')
}

export function setTrayEnabled(enabled: boolean): void {
  store.set('trayEnabled', enabled)
}

export function getAutostartEnabled(): boolean {
  return store.get('autostartEnabled')
}

export function getAutostartMinimized(): boolean {
  return store.get('autostartMinimized')
}

export function setAutostart(enabled: boolean, minimized: boolean): void {
  store.set('autostartEnabled', enabled)
  store.set('autostartMinimized', minimized)
}

export function getAutostartPlaylistId(): string | null {
  return store.get('autostartPlaylistId')
}

export function setAutostartPlaylistId(id: string | null): void {
  store.set('autostartPlaylistId', id)
}

export function getKillLweOnQuit(): boolean {
  return store.get('killLweOnQuit')
}

export function setKillLweOnQuit(enabled: boolean): void {
  store.set('killLweOnQuit', enabled)
}

export function getPauseWallpaperWithPlaylist(): boolean {
  return store.get('pauseWallpaperWithPlaylist')
}

export function setPauseWallpaperWithPlaylist(enabled: boolean): void {
  store.set('pauseWallpaperWithPlaylist', enabled)
}

export function getSkipPlaylistResume(): boolean {
  return store.get('skipPlaylistResume')
}

export function getFreshProcessOnPathChange(): boolean {
  return store.get('freshProcessOnPathChange')
}

export function setFreshProcessOnPathChange(enabled: boolean): void {
  store.set('freshProcessOnPathChange', enabled)
}

export function setSkipPlaylistResume(enabled: boolean): void {
  store.set('skipPlaylistResume', enabled)
}

export function getStopPlaylistsOnKillAll(): boolean {
  return store.get('stopPlaylistsOnKillAll')
}

export function setStopPlaylistsOnKillAll(enabled: boolean): void {
  store.set('stopPlaylistsOnKillAll', enabled)
}

export function getForgetOnKillAll(): boolean {
  return store.get('forgetOnKillAll')
}

export function setForgetOnKillAll(enabled: boolean): void {
  store.set('forgetOnKillAll', enabled)
}

export function getVideoToolSettings(): VideoToolSettings {
  return normalizeVideoSettings(store.get('videoTools'))
}

export function setVideoToolSettings(settings: unknown): VideoToolSettings {
  const clean = normalizeVideoSettings(settings)
  store.set('videoTools', clean)
  return clean
}

export function getAppearance(): Appearance {
  return normalizeAppearance(store.get('appearance'))
}

export function setAppearance(appearance: Partial<Appearance>): Appearance {
  const next = normalizeAppearance({ ...getAppearance(), ...appearance })
  store.set('appearance', next)
  return next
}

export function getLanguagePreference(): LanguagePreference {
  return normalizeLanguagePreference(store.get('language'))
}

export function setLanguagePreference(language: LanguagePreference): void {
  store.set('language', normalizeLanguagePreference(language))
}

export function getUpdateChecks(): UpdateChecks | null {
  return normalizeUpdateChecks(store.get('updateChecks'))
}

export function setUpdateChecks(checks: UpdateChecks): void {
  store.set('updateChecks', normalizeUpdateChecks(checks))
}

export function getDismissedUpdates(): Partial<Record<UpdateTarget, string>> {
  return store.get('dismissedUpdates')
}

export function setDismissedUpdates(dismissed: Partial<Record<UpdateTarget, string>>): void {
  store.set('dismissedUpdates', dismissed)
}

export function getHotkeys(): HotkeySettings {
  return normalizeHotkeys(store.get('hotkeys'))
}

export function setHotkeys(hotkeys: HotkeySettings): void {
  store.set('hotkeys', normalizeHotkeys(hotkeys))
}

export function getCardBorders(): CardBorders {
  return normalizeCardBorders(store.get('cardBorders'), store.get('voteBorders'))
}

export function setCardBorders(borders: CardBorders): CardBorders {
  const next = normalizeCardBorders(borders)
  store.set('cardBorders', next)
  return next
}

export function getCardBadges(): CardBadges {
  return normalizeCardBadges(store.get('cardBadges'))
}

export function setCardBadges(badges: CardBadges): CardBadges {
  const next = normalizeCardBadges(badges)
  store.set('cardBadges', next)
  return next
}

/** 'standalone' connects under a neutral test app id. Read on every connect */
export function getSteamIdentity(): SteamIdentity {
  return store.get('steamIdentity')
}

export function setSteamIdentity(identity: SteamIdentity): void {
  store.set('steamIdentity', identity)
}

export function getSteamBlocked(): boolean {
  return store.get('steamBlocked')
}

export function setSteamBlocked(blocked: boolean): void {
  store.set('steamBlocked', blocked)
}

export function getKeepVotes(): boolean {
  return store.get('keepVotes')
}

export function setKeepVotes(keep: boolean): void {
  store.set('keepVotes', keep)
}

export function getIgnoredCreators(): string[] {
  return store.get('ignoredCreators')
}

export function ignoreCreator(steamId: string): void {
  const current = store.get('ignoredCreators')
  if (!current.includes(steamId)) store.set('ignoredCreators', [...current, steamId])
}

export function unignoreCreator(steamId: string): void {
  store.set('ignoredCreators', store.get('ignoredCreators').filter((id) => id !== steamId))
}

export function getDefaultFps(): number | null {
  return store.get('defaultFps')
}

export function setDefaultFps(fps: number | null): void {
  store.set('defaultFps', fps)
}

export function getRecommendedFpsEnabled(): boolean {
  return store.get('recommendedFpsEnabled')
}

export function setRecommendedFpsEnabled(enabled: boolean): void {
  store.set('recommendedFpsEnabled', enabled)
}

/** pages only animate per presented frame */
export function getRecommendedWebFpsEnabled(): boolean {
  return store.get('recommendedWebFpsEnabled')
}

export function setRecommendedWebFpsEnabled(enabled: boolean): void {
  store.set('recommendedWebFpsEnabled', enabled)
}

export function getAudioScreen(): string | null {
  return store.get('audioScreen')
}

export function setAudioScreen(screen: string | null): void {
  store.set('audioScreen', screen)
}

/** 0-128 for scene and web sound, null = the wallpaper's volume */
export function getAmbientVolume(): number | null {
  return store.get('ambientVolume')
}

export function setAmbientVolume(volume: number | null): void {
  store.set('ambientVolume', volume)
}

/** 0-128, used when neither the wallpaper nor a playlist sets one */
export function getDefaultWallpaperVolume(): number {
  return store.get('defaultWallpaperVolume')
}

export function setDefaultWallpaperVolume(volume: number): void {
  store.set('defaultWallpaperVolume', volume)
}

export function getDisablePuppetAnimation(): boolean {
  return store.get('disablePuppetAnimation')
}

export function setDisablePuppetAnimation(disabled: boolean): void {
  store.set('disablePuppetAnimation', disabled)
}

export function getScriptLimits(): boolean {
  return store.get('scriptLimits')
}

export function setScriptLimits(enabled: boolean): void {
  store.set('scriptLimits', enabled)
}

export function getLeds(): LedSettings {
  return normalizeLeds(store.get('leds'))
}

export function getEngineLeds(): LedSettings | null {
  const leds = getLeds()
  return leds.enabled && leds.source === 'wallpaper' ? leds : null
}

export function setLeds(leds: LedSettings): void {
  store.set('leds', normalizeLeds(leds))
}

export function getFullscreenPauseIgnore(): string[] {
  return store.get('fullscreenPauseIgnore')
}

export function setFullscreenPauseIgnore(ids: string[]): void {
  store.set('fullscreenPauseIgnore', [...new Set(ids.map((id) => id.trim()).filter(Boolean))])
}

export function getLoader(): LoaderSettings {
  return normalizeLoader(store.get('loader'))
}

export function setLoader(loader: LoaderSettings): void {
  store.set('loader', normalizeLoader(loader))
}

export function getGlobalEngineFlags(): EngineFlags {
  return { ...store.get('engineFlags'), disableAnimations: store.get('disableAnimations') }
}

export function setGlobalEngineFlags(flags: EngineFlags): void {
  const { disableAnimations, ...rest } = flags
  store.set('engineFlags', rest)
  store.set('disableAnimations', !!disableAnimations)
}

export function getEngineFlagPresets(): EngineFlagPreset[] {
  return store.get('engineFlagPresets')
}

export function setEngineFlagPresets(presets: EngineFlagPreset[]): void {
  store.set('engineFlagPresets', presets.filter((p) => !p.builtIn))
}

const RESETS_WITH_ENGINE_SETTINGS: Record<keyof AppConfig, boolean> = {
  workshopPath: false,
  extraLibraryPaths: false,
  defaultFps: true,
  lweRepoUrl: false,
  lweRepoBranch: false,
  lweCmakeArgs: false,
  backupPath: false,
  autoUnsubscribeAfterBackup: false,
  workshopLock: false,
  trayEnabled: false,
  autostartEnabled: false,
  autostartMinimized: false,
  autostartPlaylistId: false,
  killLweOnQuit: false,
  skipPlaylistResume: false,
  pauseWallpaperWithPlaylist: false,
  freshProcessOnPathChange: true,
  stopPlaylistsOnKillAll: false,
  forgetOnKillAll: false,
  videoTools: false,
  voteBorders: false,
  cardBorders: false,
  cardBadges: false,
  recommendedFpsEnabled: true,
  recommendedWebFpsEnabled: true,
  audioScreen: true,
  ambientVolume: true,
  defaultWallpaperVolume: true,
  defaultAudioSensitivity: true,
  disablePuppetAnimation: true,
  scriptLimits: true,
  leds: true,
  fullscreenPauseIgnore: true,
  loader: true,
  disableAnimations: true,
  steamIdentity: false,
  steamBlocked: false,
  keepVotes: false,
  ignoredCreators: false,
  engineFlags: true,
  engineFlagPresets: false,
  displayMode: true,
  disabledScreens: true,
  playScreenDefault: true,
  splitScreens: true,
  appearance: false,
  language: false,
  updateChecks: false,
  dismissedUpdates: false,
  hotkeys: false
}

export function resetEngineSettings(): void {
  const keys = (Object.keys(RESETS_WITH_ENGINE_SETTINGS) as (keyof AppConfig)[]).filter(
    (key) => RESETS_WITH_ENGINE_SETTINGS[key]
  )
  store.reset(...keys)
}

export function getDisplayMode(): DisplayMode {
  return store.get('displayMode')
}

export function setDisplayMode(mode: DisplayMode): void {
  store.set('displayMode', mode)
}

export function getDisabledScreens(): string[] {
  return store.get('disabledScreens', [])
}

export function setDisabledScreens(screens: string[]): void {
  store.set('disabledScreens', screens)
}

export function getPlayScreenDefault(): ScreenTarget | null {
  return store.get('playScreenDefault', null)
}

export function setPlayScreenDefault(screen: ScreenTarget | null): void {
  store.set('playScreenDefault', screen)
}

export function getSplitScreens(): Record<string, SplitScreen> {
  return store.get('splitScreens')
}

export function setSplitScreen(screen: string, split: SplitScreen | null): void {
  const splits = { ...store.get('splitScreens') }
  // a layout picked before any wallpaper is kept
  if (split === null || (split.slots.length === 0 && split.layout === 'aspect')) delete splits[screen]
  else splits[screen] = split
  store.set('splitScreens', splits)
}

export function getDefaultAudioSensitivity(): number {
  return store.get('defaultAudioSensitivity')
}

export function setDefaultAudioSensitivity(multiplier: number): void {
  store.set('defaultAudioSensitivity', multiplier)
}

export function getLweRepoUrl(): string | null {
  return store.get('lweRepoUrl')
}

export function getLweRepoBranch(): string | null {
  return store.get('lweRepoBranch')
}

export function setLweRepo(url: string | null, branch: string | null): void {
  store.set('lweRepoUrl', url?.trim() || null)
  store.set('lweRepoBranch', branch?.trim() || null)
}

export function getLweCmakeArgs(): string | null {
  return store.get('lweCmakeArgs')
}

export function setLweCmakeArgs(args: string | null): void {
  store.set('lweCmakeArgs', args?.trim() || null)
}

export function getWeConfigPath(): string {
  return path.join(app.getPath('userData'), 'we-config.json')
}

export function importWEConfigFile(sourcePath: string): string {
  const workshopPath = getConfiguredWorkshopPath()
  if (!workshopPath) throw new Error('Workshop path must be configured before importing')

  let content = fs.readFileSync(sourcePath, 'utf8')

  const appId = String(WE_APP_ID)
  const pattern = new RegExp(
    `[A-Za-z]:[^"]*?/steamapps/workshop/content/${appId}/|` +
    `/[^"]*?/steamapps/workshop/content/${appId}/`,
    'g'
  )

  const normalizedTarget = workshopPath.endsWith('/') ? workshopPath : workshopPath + '/'
  content = content.replace(pattern, normalizedTarget)

  const destPath = getWeConfigPath()
  writeFileAtomicSync(destPath, content)
  console.log(`[Config] Imported WE config from ${sourcePath} to ${destPath}`)
  return destPath
}

export function createFreshConfig(): string {
  const destPath = getWeConfigPath()
  writeFileAtomicSync(destPath, JSON.stringify(newWeConfig(), null, '\t'))
  console.log(`[Config] Created fresh config at ${destPath}`)
  return destPath
}
