import type { ImageAdjustments } from './imageAdjustments'
import type { VideoSegment } from './videoTrim'
import type { DesktopEnvironment } from './desktop'
import type { Appearance } from './appearance'
import type { GlobalOnlyFlag } from './engineFlags'
import type { Language, LanguagePreference } from './i18n'
import type { CardBorders } from './cardBorders'
import type { CardBadges } from './cardBadges'
import type { WeTransitionMode } from './weTransitions'

import type { DayNightSettings } from './dayNight'

export type { ImageAdjustments } from './imageAdjustments'

export type WallpaperType = 'scene' | 'video' | 'web' | 'application' | 'image'

/** Every type but an application is drawn by the engine (and can span, split or be captured) */
export function playsInEngine(type: WallpaperType | undefined): boolean {
  return type !== undefined && type !== 'application'
}

export type XrayMode = 'normal' | 'full' | 'disabled'

export type ScalingMode = 'default' | 'stretch' | 'fit' | 'fill' | 'center' | 'free'

export type WorkshopQueryType =
  | 'RankedByVote'
  | 'RankedByPublicationDate'
  | 'RankedByTrend'
  | 'RankedByTotalUniqueSubscriptions'
  | 'RankedByTextSearch'
  | 'RankedByLastUpdatedDate'

export type WorkshopSource = 'all' | 'subscribed' | 'friendsFavorites' | 'friendsCreated' | 'followed'

export type ContentRating = 'everyone' | 'questionable' | 'mature' | 'uncategorized'

export interface LedSettings {
  enabled: boolean
  server: string
  /** percent, 100 leaves the colors as they are */
  brightness: number
  boost: boolean
  reduceFps: boolean
  scene: boolean
  video: boolean
  sourceMonitor: string
  /** by OpenRGB name: turned off, or never written to; any other device gets the wallpaper's colors */
  devices: Record<string, LedDeviceMode>
  /** 'effect': this app sends colors of its own and the engine none */
  source: 'wallpaper' | 'effect'
  effect: LedEffect
}

export interface LedEffect {
  kind: 'static' | 'gradient' | 'breathing' | 'cycle' | 'wave'
  /** #rrggbb */
  color: string
  color2: string
  /** 0-100 */
  speed: number
}

export interface LedEffectStatus {
  /** waiting: an engine started with LED output still feeds the devices */
  state: 'off' | 'connecting' | 'running' | 'waiting' | 'noServer' | 'oldServer'
  devices: number
}

export type LedDeviceMode = 'off' | 'skip'

export interface LedDeviceList {
  names: string[]
  supported: boolean
}

export interface LoaderSettings {
  textures: boolean
  shaders: boolean
  /** worker threads, 0 lets the engine pick */
  threads: number
}

export type SteamIdentity = 'wallpaper-engine' | 'standalone'

export interface ExtraLibrary {
  path: string
  name: string
}

export type VerifyProblem =
  | 'notInstalled'
  | 'needsUpdate'
  | 'missingFolder'
  | 'brokenProject'
  | 'missingMainFile'
  | 'missingData'
  | 'missingDependency'

export interface VerifyProgressEvent {
  done: number
  total: number
}

export interface VerifyResult {
  checked: number
  skipped: number
  damaged: string[]
}

export interface RepairResult {
  started: number
  failed: number
}

export interface WallpaperMeta {
  id: string
  title: string
  description?: string
  type: WallpaperType
  contentRating?: ContentRating
  previewUrl?: string
  previewLocal?: string
  localPath?: string
  file?: string
  fileSize?: number
  createdAt: number
  updatedAt: number
  subscribed: boolean
  appliedCount: number
  lastAppliedAt?: number
  authorSteamId?: string
  source: 'workshop' | 'local' | 'backup'
  tags: string[]
  resolutions?: string[]
  categories: string[]
  downloading?: boolean
  downloadFailed?: boolean
  fpsOverride?: number
  volumeOverride?: number
  xrayFullReveal?: boolean
  xrayDisabled?: boolean
  scalingMode?: ScalingMode
  zoom?: number
  offsetX?: number
  offsetY?: number
  alignment?: WallpaperAlignment
  clampMode?: ClampMode
  disableParallax?: boolean
  expandCanvas?: boolean
  repairAssets?: boolean
  cornerColor?: string
  imageAdjustments?: ImageAdjustments
  playbackSpeed?: number
  videoSegments?: VideoSegment[]
  videoStart?: number
  videoEnd?: number
  backedUp?: boolean
  backupDir?: string
  backupOutdated?: boolean
  unavailable?: boolean
  verifyProblem?: VerifyProblem
  disabledObjects?: string[]
  enabledObjects?: string[]
  disabledEffects?: string[]
  enabledEffects?: string[]
  propertyOverrides?: Record<string, string>
  audioSensitivity?: Record<string, number>
  soundVolume?: Record<string, number>
  customArgs?: string
  engineFlags?: WallpaperEngineFlags
  compat?: WallpaperCompat
  hdr?: boolean
  hrtf?: boolean
  videoCodec?: string
  customPreview?: string
  useOriginalPreview?: boolean
}

export type FullscreenPauseMode = 'default' | 'off' | 'active-only'

type PostProcessingQuality = 'enabled' | 'ultra'

type LightingQuality = 'disabled' | 'low' | 'medium' | 'high' | 'ultra'

type MsaaQuality = 'none' | 'x2' | 'x4' | 'x8'

/** Per axis */
type SsaaQuality = 'none' | 'x2' | 'x3' | 'x4'

export type HwdecBackend = 'auto' | 'no' | 'vaapi' | 'vaapi-copy' | 'nvdec' | 'nvdec-copy' | 'vulkan'

type WebFramesMode = 'auto' | 'shm' | 'dmabuf'

type FrameLimiter = 'budget' | 'fixed'

type JpegDecoder = 'original' | 'fast'

/** auto = while the default output is headphones */
export type HrtfMode = 'auto' | 'on' | 'off'

export const OWN_TRANSITIONS = ['none', 'fade', 'slide-left', 'slide-right', 'wipe-left', 'wipe-right', 'zoom'] as const

export type TransitionMode = (typeof OWN_TRANSITIONS)[number] | WeTransitionMode

export type RenderResolution = 'full' | 'half' | 'quarter'

export type RenderScale = '1' | '0.75' | '0.5' | '0.33' | '0.25'

export const TRANSITION_DURATIONS = ['300', '600', '1000', '1500', '2500'] as const

export type TransitionDuration = (typeof TRANSITION_DURATIONS)[number]

export type BatteryFps = 'off' | 'pause' | '10' | '15' | '20' | '30'

export type IdlePause = 'off' | '1' | '5' | '10' | '15' | '30'

export interface EngineFlags {
  disableParticles?: boolean
  noDesktopIcons?: boolean
  disableMouse?: boolean
  disableAnimations?: boolean
  noAudioProcessing?: boolean
  fullscreenPause?: FullscreenPauseMode
  pauseOnFocus?: boolean
  pauseOnMaximized?: boolean
  automute?: boolean
  silent?: boolean
  hdr?: boolean
  postProcessing?: PostProcessingQuality
  volumetrics?: LightingQuality
  shadows?: LightingQuality
  ssao?: LightingQuality
  pcss?: boolean
  msaa?: MsaaQuality
  ssaa?: SsaaQuality
  hwdec?: HwdecBackend
  webFrames?: WebFramesMode
  frameLimiter?: FrameLimiter
  jpegDecoder?: JpegDecoder
  hrtf?: HrtfMode
  audioInput?: string
  audioInputVolume?: number
  audioInputThreshold?: number
  transition?: TransitionMode
  transitionDuration?: TransitionDuration
  resolution?: RenderResolution
  noLockPause?: boolean
  allowParallaxOverflow?: boolean
  noShaderCache?: boolean
  effectBounds?: boolean
  renderScale?: RenderScale
  batteryFps?: BatteryFps
  idlePause?: IdlePause
  windowed?: boolean
  windowBackground?: boolean
  kdeBackgroundLayer?: boolean
}

export type WallpaperEngineFlags = Omit<EngineFlags, GlobalOnlyFlag>

export interface EngineFlagPreset {
  id: string
  name: string
  flags: EngineFlags
  fps?: number | null
  builtIn?: boolean
}

export type CrashPhase = 'launch' | 'hotswap' | 'runtime'

interface WallpaperCrash {
  at: number
  phase: CrashPhase
  screen: string
  log: string[]
}

export interface WallpaperCompat {
  hotswapCrash?: boolean
  freshLaunch?: 'ok' | 'crash'
  runtimeCrashes?: number
  lastCrash?: WallpaperCrash
  note?: string
}

export type CompatStatus = 'ok' | 'crashes' | 'hotswap-only' | 'hotswap-untested' | 'unstable'

export interface CrashEvent {
  wallpaperId: string
  title: string
  screen: string
  phase: CrashPhase
  outcome: string
}

export type ScreenTarget = string

export type DisplayMode = 'shared' | 'per-screen' | 'span'

export interface ScreenAssignment {
  screen: ScreenTarget
  wallpaperId: string
  split: boolean
  span: string[] | null
}

export type SplitLayout = 'aspect' | 'equal' | 'center'

interface SplitSlot {
  wallpaperId: string
  scalingMode?: ScalingMode
}

export interface SplitScreen {
  layout: SplitLayout
  slots: SplitSlot[]
}

type PickedAction =
  | { type: 'wallpaper'; wallpaperId: string }
  /** the item and the pause only where a screen goes back to it */
  | { type: 'playlist'; playlistId: string; itemId?: string; paused?: boolean }
  | { type: 'stop' }

export type ScreenAction =
  | PickedAction
  | { type: 'split'; wallpaperId: string }
  | { type: 'span'; wallpaperId: string; screens: string[] }

export type ScheduleAction = PickedAction | { type: 'profile'; profileId: string }

export interface Profile {
  id: string
  name: string
  screens: Record<ScreenTarget, ScreenAction>
}

export type AppRuleCondition =
  | { type: 'process'; names: string[] }
  | { type: 'audio' }

export interface AppRule {
  id: string
  name: string
  enabled: boolean
  condition: AppRuleCondition
  action: ScheduleAction
  screen: ScreenTarget
  revert: boolean
  weImport?: { name: string; playlistId: string }
}

export interface AudioInputDevice {
  name: string
  description: string
  monitor: boolean
}

export type ScheduleTrigger =
  | { type: 'time'; time: string; days: number[] }
  | { type: 'theme'; theme: 'dark' | 'light' }

export interface ScheduleRule {
  id: string
  name: string
  enabled: boolean
  trigger: ScheduleTrigger
  action: ScheduleAction
  screen: ScreenTarget
}

export interface LweSceneObject {
  id: string
  name: string
  type: 'image' | 'particle' | 'text' | 'sound' | 'unknown'
}

export interface LweSceneEffect {
  id: string
  /** Not unique across objects */
  name: string
  objectId: string
  objectName: string
  group: string
}

export interface LweFontNeed {
  kind: 'font' | 'emoji'
  family: string
  /** installed, a metric compatible clone stands in (compatible), or something else does (missing) */
  status: 'installed' | 'compatible' | 'missing'
  using: string
  objects: string[]
}

export interface UserFont {
  name: string
  size: number
}

export interface LweAudioObject {
  objectId: string
  objectName: string
  property: string
  minvalue: number
  maxvalue: number
  frequency: number
  smoothing: number
}

export interface LweProperty {
  name: string
  type:
    | 'slider'
    | 'boolean'
    | 'color'
    | 'combo'
    | 'text'
    | 'scene-texture'
    | 'file'
    | 'textinput'
    | 'usershortcut'
    | 'divider'
    | 'image'
    | 'button'
    | 'quickeffect'
    | 'unknown'
  text?: string
  value: string
  min?: number
  max?: number
  step?: number
  options?: { value: string; label: string }[]
  layout?: PropertyLayout
}

/** What WE 2.9 shows of a design-only property: alert boxes, icons, dividers, images, Markdown text */
export interface PropertyLayout {
  /** the text as safe HTML (only strong / em / s / br / links with data-user-property-url) */
  html?: string
  alertType?: 'info' | 'success' | 'warning' | 'danger'
  /** a Font Awesome class name like fa-info-circle */
  icon?: string
  /** image: an absolute path inside the wallpaper folder */
  imagePath?: string
  fit?: boolean
  url?: string
}

export interface DesktopApplication {
  name: string
  file: string
}

export interface WorkshopAuthorInfo {
  steamId: string
  name: string
  avatarUrl: string
}

export interface WorkshopItem {
  publishedFileId: string
  title: string
  description: string
  previewUrl: string
  creatorSteamId: string
  tags: string[]
  timeUpdated: number
  subscriptions: number
  upvotes: number
  downvotes: number
  isSubscribed: boolean
  fileSize?: number
}

export interface WorkshopQueryParams {
  source?: WorkshopSource
  searchText?: string
  tags?: string[]
  queryType?: WorkshopQueryType
  /** time window for RankedByTrend, ignored by every other sort */
  trendDays?: number
  /** unix seconds, only items published in this range */
  createdStart?: number
  createdEnd?: number
  page?: number
}

export interface WorkshopQueryResult {
  items: WorkshopItem[]
  page: number
  totalResults: number
}

export interface CreatorWorkshopQueryParams {
  searchText?: string
  tags?: string[]
  queryType?: WorkshopQueryType
  page?: number
}

export interface ApplyWallpaperOptions {
  wallpaperId: string
  screen?: ScreenTarget
}

// write failed, or Steam's favorites list never showed it
export interface FavoriteFailure {
  add: boolean
  message: string
  readBack: boolean
}

export interface ItemVote {
  liked: boolean
  disliked: boolean
}

export interface VotesLost {
  ids: string[]
  kept: boolean
}

export interface FavoriteStatus {
  failed: Record<string, FavoriteFailure>
  // written, not yet in the favorites list
  checking: string[]
}

export interface DownloadProgressEvent {
  itemId: string
  bytesDownloaded: number
  bytesTotal: number
  percentage: number
  status: 'downloading' | 'completed' | 'error'
}

export interface SubscriptionChange {
  id: string
  subscribed: boolean
}

export interface LibraryFilters {
  type?: WallpaperType
  contentRating?: ContentRating
  searchText?: string
  sortBy?: 'title' | 'createdAt' | 'updatedAt' | 'lastApplied' | 'appliedCount' | 'fileSize' | 'duration'
  sortDir?: 'asc' | 'desc'
}

export interface WallpaperFolder {
  id: string
  title: string
  items: string[]
  parentId?: string
}

export interface GnomeExtensionStatus {
  needed: boolean
  state: 'not-needed' | 'active' | 'outdated' | 'needs-relogin' | 'disabled' | 'not-installed' | 'error'
  bundled?: boolean
  bundledVersion?: string
  installedVersion?: string
  detail?: string
  flatpakCommands?: string[]
}

export interface LweStatus {
  installed: boolean
  path?: string
  version?: string
  asset?: string
  /** downloaded, but its system libraries are missing */
  incomplete?: boolean
  managedBy?: string
}

export interface EditorStatus {
  installed: boolean
  path?: string
  engineInstalled: boolean
}

export interface DesktopIconsStatus {
  enabled: boolean
  problem?: 'not-kde' | 'not-wayland' | 'missing-lib' | 'unavailable-distro' | 'missing-modules' | 'failed'
  detail?: string
  command?: string
}

export type LinuxDistro = 'fedora' | 'arch' | 'debian' | 'suse' | 'unknown'

export interface LwePrebuiltTarget {
  supported: boolean
  asset?: string
  label?: string
  reason?: string
  managed?: boolean
}

export interface LweInstallProgress {
  stage: 'installing-deps' | 'downloading' | 'cloning' | 'building' | 'installing' | 'done' | 'error'
  message: string
  percentage: number
}

export interface UpdateChecks {
  app: boolean
  engine: boolean
}

export type UpdateTarget = keyof UpdateChecks

export type AppInstallKind = 'appimage' | 'deb' | 'flatpak' | 'pacman' | 'rpm' | 'source' | 'unknown'

export type EngineInstallKind = 'prebuilt' | 'package' | 'build' | 'bundled'

export interface AvailableUpdate {
  version: string
  current: string | null
  notes: string
  url: string
  publishedAt: string
}

export interface ReleaseChoice {
  tag: string
  publishedAt: string
  prerelease: boolean
}

export interface AppUpdateProgress {
  stage: 'downloading' | 'installing' | 'ready' | 'error'
  percentage: number
  version?: string
  message?: string
}

export interface UpdateStatus {
  checks: UpdateChecks | null
  checking: boolean
  checkedAt: number | null
  checked: UpdateChecks
  error: string | null
  appVersion: string
  appInstall: AppInstallKind
  app: AvailableUpdate | null
  appProgress: AppUpdateProgress | null
  engineInstall: EngineInstallKind | null
  engineManagedBy?: string
  engineVersion: string | null
  engine: AvailableUpdate | null
  dismissed: Partial<Record<UpdateTarget, string>>
  snoozed: Partial<Record<UpdateTarget, string>>
}

export interface BackupProgressEvent {
  itemId: string
  percentage: number
  status: 'copying' | 'verifying' | 'completed' | 'error'
  message?: string
  action?: 'backup' | 'copy' | 'move'
}

export interface TransferFailure {
  id: string
  title: string
  reason: string
}

export interface PlaylistItem {
  wallpaperId: string
  volume?: number
  durationSec?: number
  /** daytime mode: the time of day this item runs until, as minutes since midnight. Items without one share the time */
  endMinute?: number
  night?: boolean
}

export type PlaylistItemPatch = Partial<Omit<PlaylistItem, 'wallpaperId'>>

export const PLAYLIST_MODES = ['timer', 'daytime', 'dayofweek', 'logon'] as const

export type PlaylistMode = (typeof PLAYLIST_MODES)[number]

export const PLAYLIST_SORTS = ['manual', 'title', 'createdAt'] as const

export interface PlaylistSettings {
  mode?: PlaylistMode
  randomize: boolean
  sortBy: (typeof PLAYLIST_SORTS)[number]
  defaultDurationSec: number
  finishVideos?: boolean
  favoritesOnly?: boolean
  /** Wallpaper Engine 2.9 day / night playlist: the mode then times or holds each list (timer or logon) */
  dayNight?: DayNightSettings
  transition?: TransitionMode
  transitionDuration?: TransitionDuration
  /** 0-100 */
  defaultVolume: number
}

export interface Playlist {
  id: string
  title: string
  items: PlaylistItem[]
  settings: PlaylistSettings
  createdAt: number
  updatedAt: number
}

export interface PlaylistPlaybackState {
  screen: ScreenTarget
  playlistId: string | null
  currentItemId: string | null
  currentIndex: number
  isPlaying: boolean
  order: string[]
}

export interface GraphicsWarning {
  kind: 'software' | 'flatpak-nvidia'
  renderer?: string
  extension?: string
}

export type WorkshopLockKind = 'subscribe' | 'unsubscribe' | 'repair' | 'remove'

export interface WorkshopLockPending {
  id: string
  kind: WorkshopLockKind
  itemId: string
  title: string
  origin: 'app' | 'steam'
}

export interface WorkshopLockState {
  supported: boolean
  enabled: boolean
  locked: boolean
  busy: boolean
  path: string
  error: string | null
  pending: WorkshopLockPending[]
}

export interface StaleAcfReport {
  status: 'ok' | 'noFile' | 'needsSteam' | 'standalone' | 'error'
  file: string
  listed: number
  stale: { id: string; title: string | null }[]
  error: string | null
}

export interface StaleAcfClearResult {
  status: 'done' | 'nothing' | 'steamRunning' | 'error'
  removed: number
  backup: string | null
  error: string | null
}

export interface AppConfigSnapshot {
  workshopPath: string | null
  defaultWorkshopPath: string
  extraLibraries: ExtraLibrary[]
  defaultFps: number | null
  recommendedFpsEnabled: boolean
  recommendedWebFpsEnabled: boolean
  lweRepoUrl: string | null
  lweRepoBranch: string | null
  lweCmakeArgs: string | null
  defaultLweRepoUrl: string
  backupPath: string | null
  autoUnsubscribeAfterBackup: boolean
  trayEnabled: boolean
  autostartSupported: boolean
  autostartCompositorLine: string | null
  autostartEnabled: boolean
  autostartMinimized: boolean
  autostartPlaylistId: string | null
  killLweOnQuit: boolean
  skipPlaylistResume: boolean
  pauseWallpaperWithPlaylist: boolean
  freshProcessOnPathChange: boolean
  stopPlaylistsOnKillAll: boolean
  forgetOnKillAll: boolean
  cardBorders: CardBorders
  cardBadges: CardBadges
  audioScreen: string | null
  ambientVolume: number | null
  defaultWallpaperVolume: number
  defaultAudioSensitivity: number
  disablePuppetAnimation: boolean
  scriptLimits: boolean
  leds: LedSettings
  fullscreenPauseIgnore: string[]
  loader: LoaderSettings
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
  uiLanguage: Language
  appearanceRestartNeeded: boolean
  windowTranslucent: boolean
  desktopEnv: DesktopEnvironment
  displayServer: 'wayland' | 'x11' | 'unknown'
}

/** position and x/y are 0 to 100 (50 is centred), zoom 0 to 200 (100 is native size) */
export interface WallpaperAlignment {
  position: number
  x: number
  y: number
  zoom: number
}

export type ClampMode = 'clamp' | 'border' | 'repeat'

export interface HotswapSettings {
  disabledObjects?: string[]
  enabledObjects?: string[]
  volume?: number
  xray?: XrayMode
  scaling?: string
  zoom?: number
  offsetX?: number
  offsetY?: number
  alignment?: WallpaperAlignment
  disableParallax?: boolean
  expandCanvas?: boolean
  repairAssets?: boolean
  cornerColor?: string
  imageAdjustments?: ImageAdjustments
  speed?: number
  videoSegments?: VideoSegment[]
  videoSeek?: number
  propertyOverrides?: Record<string, string>
  /** Empty string = every screen can produce audio */
  audioScreen?: string
  ambientVolume?: number
  audioSensitivity?: Record<string, number>
  soundVolume?: Record<string, number>
}
