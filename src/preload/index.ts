import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type {
  OptimizeOptions,
  OptimizeProgress,
  OptimizeResult,
  QuickProgress,
  QuickReport,
  QuickTrim,
  VideoProbe,
  VideoToolSettings,
  VideoToolsStatus
} from '@shared/video-tools'
import { IpcChannels } from '../shared/ipc-channels'
import type { NewWallpaperDraft, NewWallpaperRequest, NewWallpaperResult } from '../shared/newWallpaper'
import type { HotkeyAction, HotkeyState, PlaybackHotkey } from '../shared/hotkeys'
import type { Appearance } from '../shared/appearance'
import type { Language, LanguagePreference } from '../shared/i18n'
import type { CardBorders } from '../shared/cardBorders'
import type { CardBadges } from '../shared/cardBadges'
import type {
  AppConfigSnapshot,
  HotswapSettings,
  WorkshopQueryParams,
  WorkshopQueryResult,
  WorkshopItem,
  CreatorWorkshopQueryParams,
  WallpaperMeta,
  WallpaperFolder,
  LibraryFilters,
  WorkshopAuthorInfo,
  ApplyWallpaperOptions,
  DownloadProgressEvent,
  SubscriptionChange,
  LweStatus,
  EditorStatus,
  GnomeExtensionStatus,
  LwePrebuiltTarget,
  LweInstallProgress,
  LinuxDistro,
  LweSceneObject,
  LweProperty,
  LweAudioObject,
  LweSceneEffect,
  LweFontNeed,
  AudioInputDevice,
  AppRule,
  Profile,
  UserFont,
  DesktopApplication,
  BackupProgressEvent,
  VerifyProgressEvent,
  VerifyResult,
  RepairResult,
  Playlist,
  PlaylistSettings,
  PlaylistPlaybackState,
  SteamIdentity,
  LedDeviceList,
  LedEffectStatus,
  LedSettings,
  LoaderSettings,
  ExtraLibrary,
  EngineFlags,
  EngineFlagPreset,
  DisplayMode,
  ScreenTarget,
  ScreenAssignment,
  SplitScreen,
  ScheduleRule,
  CrashEvent,
  FavoriteStatus,
  ItemVote,
  VotesLost,
  ReleaseChoice,
  UpdateChecks,
  UpdateStatus,
  DesktopIconsStatus,
  GraphicsWarning,
  WorkshopLockState,
  StaleAcfReport,
  StaleAcfClearResult,
  UpdateTarget,
  PlaylistItemPatch,
  TransferFailure
} from '../shared/types'
import type { FolderPlaylist, FolderRestore, PlaylistExportResult, PlaylistFileKind, PlaylistImportResult } from '../shared/playlistFile'
import type { OwnTagsPatch } from '../shared/ownWallpaper'
import type { LanCommand, LanServerInfo, LanSyncSettings, LanSyncStatus } from '../shared/lanSync'

import type { EditorCommand, EditUploadResult } from '../shared/editorCommand'
import type { PublishInspection, PublishProgress, PublishRequest, PublishResult } from '../shared/workshop-publish'

const subscription =
  <T>(channel: string) =>
  (cb: (payload: T) => void): (() => void) => {
    const listener = (_: Electron.IpcRendererEvent, payload: T) => { cb(payload) }
    ipcRenderer.on(channel, listener)
    return () => ipcRenderer.off(channel, listener)
  }

const api = {
  workshop: {
    query: (params: WorkshopQueryParams): Promise<WorkshopQueryResult> =>
      ipcRenderer.invoke(IpcChannels.WORKSHOP_QUERY, params),
    getItem: (publishedFileId: string): Promise<WorkshopItem | null> =>
      ipcRenderer.invoke(IpcChannels.WORKSHOP_GET_ITEM, publishedFileId),
    queryByCreator: (
      creatorSteamId: string,
      params?: CreatorWorkshopQueryParams
    ): Promise<WorkshopQueryResult> =>
      ipcRenderer.invoke(IpcChannels.WORKSHOP_QUERY_BY_CREATOR, creatorSteamId, params),
    takePendingPublish: (): Promise<string | null> => ipcRenderer.invoke(IpcChannels.WORKSHOP_PUBLISH_PENDING),
    takePendingEditorCommand: (): Promise<EditorCommand | null> => ipcRenderer.invoke(IpcChannels.EDITOR_COMMAND_PENDING),
    listUploads: (): Promise<WorkshopItem[]> => ipcRenderer.invoke(IpcChannels.WORKSHOP_UPLOADS_LIST),
    deleteUpload: (id: string): Promise<{ ok: boolean; stillListed?: boolean; error?: string }> =>
      ipcRenderer.invoke(IpcChannels.WORKSHOP_UPLOADS_DELETE, id),
    editUpload: (id: string): Promise<EditUploadResult> => ipcRenderer.invoke(IpcChannels.WORKSHOP_UPLOADS_EDIT, id),
    pickPublishFolder: (): Promise<string | null> => ipcRenderer.invoke(IpcChannels.WORKSHOP_PUBLISH_PICK),
    inspectPublish: (folder: string): Promise<PublishInspection> =>
      ipcRenderer.invoke(IpcChannels.WORKSHOP_PUBLISH_INSPECT, folder),
    publish: (request: PublishRequest): Promise<PublishResult> =>
      ipcRenderer.invoke(IpcChannels.WORKSHOP_PUBLISH_START, request)
  },

  steam: {
    isRunning: (): Promise<boolean> => ipcRenderer.invoke(IpcChannels.STEAM_IS_RUNNING),
    subscribe: (itemId: string): Promise<{ ok: boolean; locked: boolean; installed: boolean }> =>
      ipcRenderer.invoke(IpcChannels.STEAM_SUBSCRIBE, itemId),
    unsubscribe: (itemId: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.STEAM_UNSUBSCRIBE, itemId),
    redownload: (itemId: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.STEAM_REDOWNLOAD, itemId),
    verify: (itemIds?: string[]): Promise<VerifyResult> => ipcRenderer.invoke(IpcChannels.STEAM_VERIFY, itemIds),
    repair: (itemIds: string[]): Promise<RepairResult> => ipcRenderer.invoke(IpcChannels.STEAM_REPAIR, itemIds),
    vote: (itemId: string, voteUp: boolean): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.STEAM_VOTE, itemId, voteUp),
    openWorkshopItem: (itemId: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.STEAM_OPEN_WORKSHOP, itemId),
    getVotedIds: (): Promise<string[]> =>
      ipcRenderer.invoke(IpcChannels.STEAM_GET_VOTED_IDS),
    getDislikedIds: (): Promise<string[]> =>
      ipcRenderer.invoke(IpcChannels.STEAM_GET_DISLIKED_IDS),
    getFailedVotes: (): Promise<Record<string, string>> =>
      ipcRenderer.invoke(IpcChannels.STEAM_GET_FAILED_VOTES),
    checkVote: (itemId: string): Promise<ItemVote | null> =>
      ipcRenderer.invoke(IpcChannels.STEAM_CHECK_VOTE, itemId),
    favorite: (itemId: string, add: boolean): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.STEAM_FAVORITE, itemId, add),
    getFavoriteIds: (): Promise<string[]> =>
      ipcRenderer.invoke(IpcChannels.STEAM_GET_FAVORITE_IDS),
    getFavoriteStatus: (): Promise<FavoriteStatus> =>
      ipcRenderer.invoke(IpcChannels.STEAM_GET_FAVORITE_STATUS),
    getAuthorInfo: (steamId: string): Promise<WorkshopAuthorInfo | null> =>
      ipcRenderer.invoke(IpcChannels.STEAM_GET_AUTHOR_INFO, steamId)
  },

  library: {
    getAll: (filters?: LibraryFilters): Promise<WallpaperMeta[]> =>
      ipcRenderer.invoke(IpcChannels.LIBRARY_GET_ALL, filters),
    probeDurations: (ids: string[]): Promise<void> => ipcRenderer.invoke(IpcChannels.LIBRARY_PROBE_DURATIONS, ids),
    getOne: (id: string): Promise<WallpaperMeta | null> =>
      ipcRenderer.invoke(IpcChannels.LIBRARY_GET_ONE, id),
    update: (id: string, patch: Partial<WallpaperMeta>): Promise<WallpaperMeta | null> =>
      ipcRenderer.invoke(IpcChannels.LIBRARY_UPDATE, id, patch),
    scan: (): Promise<{ imported: number; skipped: number; removed: number }> =>
      ipcRenderer.invoke(IpcChannels.LIBRARY_SCAN),
    distinctTags: (): Promise<string[]> =>
      ipcRenderer.invoke(IpcChannels.LIBRARY_DISTINCT_TAGS),
    resetFpsOverrides: (): Promise<{ count: number }> =>
      ipcRenderer.invoke(IpcChannels.LIBRARY_RESET_FPS_OVERRIDES),
    checkUnavailable: (): Promise<{ checked: number; unavailable: number; changed: boolean; failed: boolean }> =>
      ipcRenderer.invoke(IpcChannels.LIBRARY_CHECK_UNAVAILABLE),
    transfer: (
      ids: string[],
      libraryPath: string,
      mode: 'copy' | 'move'
    ): Promise<{ done: number; alreadyThere: number; failed: TransferFailure[] }> =>
      ipcRenderer.invoke(IpcChannels.LIBRARY_TRANSFER, ids, libraryPath, mode),
    deleteLocal: (ids: string[]): Promise<{ removed: number; failed: TransferFailure[] }> =>
      ipcRenderer.invoke(IpcChannels.LIBRARY_DELETE_LOCAL, ids),
    editOwnTags: (ids: string[], patch: OwnTagsPatch): Promise<{ changed: number; failed: TransferFailure[] }> =>
      ipcRenderer.invoke(IpcChannels.LIBRARY_EDIT_OWN_TAGS, ids, patch)
  },

  config: {
    get: (): Promise<AppConfigSnapshot> => ipcRenderer.invoke(IpcChannels.CONFIG_GET),
    setEngineFlags: (flags: EngineFlags): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_ENGINE_FLAGS, flags),
    setEnginePresets: (presets: EngineFlagPreset[]): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_ENGINE_PRESETS, presets),
    resetEngineSettings: (): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_RESET_ENGINE_SETTINGS),
    setDisabledScreens: (screens: string[]): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_DISABLED_SCREENS, screens),
    setPlayScreenDefault: (screen: ScreenTarget | null): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_PLAY_SCREEN_DEFAULT, screen),
    setDisplayMode: (mode: DisplayMode): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_DISPLAY_MODE, mode),
    setWorkshopPath: (p: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_WORKSHOP_PATH, p),
    setExtraLibraries: (libraries: ExtraLibrary[]): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_EXTRA_LIBRARIES, libraries),
    setDefaultFps: (fps: number | null): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_DEFAULT_FPS, fps),
    setRecommendedFpsEnabled: (enabled: boolean): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_RECOMMENDED_FPS, enabled),
    setRecommendedWebFpsEnabled: (enabled: boolean): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_RECOMMENDED_WEB_FPS, enabled),
    setLweRepo: (url: string | null, branch: string | null): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_LWE_REPO, url, branch),
    setLweCmakeArgs: (args: string | null): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_LWE_CMAKE_ARGS, args),
    setBackupPath: (p: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_BACKUP_PATH, p),
    setAutoUnsubscribeAfterBackup: (enabled: boolean): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_AUTO_UNSUBSCRIBE, enabled),
    pickFolder: (title?: string): Promise<string | null> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_PICK_FOLDER, title),
    pickFile: (): Promise<string | null> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_PICK_FILE),
    importWE: (
      sourcePath: string
    ): Promise<{
      folders: number
      playlists: number
      report: PlaylistImportResult
      appRules: { imported: number; skipped: number }
      configPath: string
    }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_IMPORT_WE, sourcePath),
    createFresh: (): Promise<{ configPath: string }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_CREATE_FRESH),
    setTrayEnabled: (enabled: boolean): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_TRAY_ENABLED, enabled),
    setKillLweOnQuit: (enabled: boolean): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_KILL_LWE_ON_QUIT, enabled),
    setSkipPlaylistResume: (enabled: boolean): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_SKIP_PLAYLIST_RESUME, enabled),
    setPauseWallpaperWithPlaylist: (enabled: boolean): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_PAUSE_WALLPAPER_WITH_PLAYLIST, enabled),
    setFreshProcessOnPathChange: (enabled: boolean): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_FRESH_PROCESS_ON_PATH_CHANGE, enabled),
    setStopPlaylistsOnKillAll: (enabled: boolean): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_STOP_PLAYLISTS_ON_KILL_ALL, enabled),
    setForgetOnKillAll: (enabled: boolean): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_FORGET_ON_KILL_ALL, enabled),
    setCardBorders: (borders: CardBorders): Promise<CardBorders> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_CARD_BORDERS, borders),
    setCardBadges: (badges: CardBadges): Promise<CardBadges> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_CARD_BADGES, badges),
    setAppearance: (appearance: Partial<Appearance>): Promise<Appearance> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_APPEARANCE, appearance),
    setLanguage: (language: LanguagePreference): Promise<Language> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_LANGUAGE, language),
    setAutostart: (
      enabled: boolean,
      minimized: boolean,
      playlistId: string | null
    ): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_AUTOSTART, enabled, minimized, playlistId),
    setAudioScreen: (screen: string | null): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_AUDIO_SCREEN, screen),
    setAmbientVolume: (volume: number | null): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_AMBIENT_VOLUME, volume),
    setDefaultWallpaperVolume: (volume: number): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_DEFAULT_WALLPAPER_VOLUME, volume),
    setDefaultAudioSensitivity: (multiplier: number): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_DEFAULT_AUDIO_SENSITIVITY, multiplier),
    setDisablePuppetAnimation: (disabled: boolean): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_DISABLE_PUPPET_ANIMATION, disabled),
    setScriptLimits: (enabled: boolean): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_SCRIPT_LIMITS, enabled),
    setLoader: (loader: LoaderSettings): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_LOADER, loader),
    setLeds: (leds: LedSettings): Promise<{ ok: boolean }> => ipcRenderer.invoke(IpcChannels.CONFIG_SET_LEDS, leds),
    getLedEffectStatus: (): Promise<LedEffectStatus> => ipcRenderer.invoke(IpcChannels.CONFIG_LED_EFFECT_STATUS),
    listLedDevices: (server: string): Promise<LedDeviceList> => ipcRenderer.invoke(IpcChannels.CONFIG_LIST_LED_DEVICES, server),
    setSteamBlocked: (blocked: boolean): Promise<{ ok: boolean }> => ipcRenderer.invoke(IpcChannels.CONFIG_SET_STEAM_BLOCKED, blocked),
    setKeepVotes: (keep: boolean): Promise<{ ok: boolean }> => ipcRenderer.invoke(IpcChannels.CONFIG_SET_KEEP_VOTES, keep),
    setFullscreenPauseIgnore: (ids: string[]): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_FULLSCREEN_PAUSE_IGNORE, ids),
    setSteamIdentity: (identity: SteamIdentity): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_SET_STEAM_IDENTITY, identity),
    ignoreCreator: (steamId: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_IGNORE_CREATOR, steamId),
    unignoreCreator: (steamId: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_UNIGNORE_CREATOR, steamId)
  },

  lanSync: {
    get: (): Promise<{ settings: LanSyncSettings; status: LanSyncStatus }> => ipcRenderer.invoke(IpcChannels.LAN_SYNC_GET),
    set: (patch: Partial<LanSyncSettings>): Promise<{ settings: LanSyncSettings; status: LanSyncStatus }> => ipcRenderer.invoke(IpcChannels.LAN_SYNC_SET, patch),
    discover: (port: number): Promise<LanServerInfo[]> => ipcRenderer.invoke(IpcChannels.LAN_SYNC_DISCOVER, port),
    command: (command: LanCommand): Promise<void> => ipcRenderer.invoke(IpcChannels.LAN_SYNC_COMMAND, command),
  },
  playlist: {
    findFolderPlaylists: (): Promise<FolderPlaylist[]> => ipcRenderer.invoke(IpcChannels.PLAYLIST_FIND_FOLDERS),
    restoreFolderPlaylists: (removeFolders: boolean): Promise<FolderRestore> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_RESTORE_FOLDERS, removeFolders),
    importFile: (): Promise<PlaylistImportResult | null> => ipcRenderer.invoke(IpcChannels.PLAYLIST_IMPORT_FILE),
    exportFile: (id: string, format: PlaylistFileKind): Promise<PlaylistExportResult | null> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_EXPORT_FILE, id, format),
    getAll: (): Promise<Playlist[]> => ipcRenderer.invoke(IpcChannels.PLAYLIST_GET_ALL),
    create: (title: string): Promise<Playlist> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_CREATE, title),
    rename: (id: string, title: string): Promise<Playlist | null> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_RENAME, id, title),
    delete: (id: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_DELETE, id),
    updateSettings: (id: string, patch: Partial<PlaylistSettings>): Promise<Playlist | null> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_UPDATE_SETTINGS, id, patch),
    addItems: (id: string, wallpaperIds: string[]): Promise<Playlist | null> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_ADD_ITEMS, id, wallpaperIds),
    removeItems: (id: string, wallpaperIds: string[]): Promise<Playlist | null> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_REMOVE_ITEMS, id, wallpaperIds),
    reorderItems: (id: string, orderedWallpaperIds: string[]): Promise<Playlist | null> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_REORDER_ITEMS, id, orderedWallpaperIds),
    updateItem: (
      id: string,
      wallpaperId: string,
      patch: PlaylistItemPatch
    ): Promise<Playlist | null> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_UPDATE_ITEM, id, wallpaperId, patch),
    start: (id: string, screen?: ScreenTarget): Promise<PlaylistPlaybackState[]> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_START, id, screen),
    playItem: (id: string, wallpaperId: string, screen?: ScreenTarget): Promise<PlaylistPlaybackState[]> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_PLAY_ITEM, id, wallpaperId, screen),
    stop: (screen?: ScreenTarget): Promise<PlaylistPlaybackState[]> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_STOP, screen),
    pause: (screens?: ScreenTarget[]): Promise<PlaylistPlaybackState[]> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_PAUSE, screens),
    resume: (screens?: ScreenTarget[]): Promise<PlaylistPlaybackState[]> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_RESUME, screens),
    next: (screens?: ScreenTarget[]): Promise<PlaylistPlaybackState[]> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_NEXT, screens),
    previous: (screens?: ScreenTarget[]): Promise<PlaylistPlaybackState[]> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_PREVIOUS, screens),
    getState: (): Promise<PlaylistPlaybackState[]> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_GET_STATE)
  },

  hotkeys: {
    get: (): Promise<HotkeyState> => ipcRenderer.invoke(IpcChannels.HOTKEYS_GET),
    set: (action: HotkeyAction, combo: string): Promise<HotkeyState> => ipcRenderer.invoke(IpcChannels.HOTKEYS_SET, action, combo),
    reset: (): Promise<HotkeyState> => ipcRenderer.invoke(IpcChannels.HOTKEYS_RESET),
    setSystemWide: (enabled: boolean): Promise<HotkeyState> => ipcRenderer.invoke(IpcChannels.HOTKEYS_SET_SYSTEM_WIDE, enabled),
    suspend: (suspended: boolean): Promise<HotkeyState> => ipcRenderer.invoke(IpcChannels.HOTKEYS_SUSPEND, suspended),
    run: (action: PlaybackHotkey): Promise<void> => ipcRenderer.invoke(IpcChannels.HOTKEYS_RUN, action)
  },

  folders: {
    getAll: (): Promise<WallpaperFolder[]> =>
      ipcRenderer.invoke(IpcChannels.FOLDERS_GET_ALL),
    create: (title: string, parentId?: string): Promise<WallpaperFolder> =>
      ipcRenderer.invoke(IpcChannels.FOLDERS_CREATE, title, parentId),
    rename: (id: string, title: string): Promise<WallpaperFolder | null> =>
      ipcRenderer.invoke(IpcChannels.FOLDERS_RENAME, id, title),
    delete: (id: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.FOLDERS_DELETE, id),
    addItems: (folderId: string, itemIds: string[]): Promise<WallpaperFolder | null> =>
      ipcRenderer.invoke(IpcChannels.FOLDERS_ADD_ITEMS, folderId, itemIds),
    removeItems: (folderId: string, itemIds: string[]): Promise<WallpaperFolder | null> =>
      ipcRenderer.invoke(IpcChannels.FOLDERS_REMOVE_ITEMS, folderId, itemIds),
    cleanup: (): Promise<{ removed: number }> =>
      ipcRenderer.invoke(IpcChannels.FOLDERS_CLEANUP)
  },

  newWallpaper: {
    pathForFile: (file: File): string => webUtils.getPathForFile(file),
    pickFiles: (): Promise<string[]> =>
      ipcRenderer.invoke(IpcChannels.NEW_WALLPAPER_PICK),
    draft: (source: string): Promise<NewWallpaperDraft> =>
      ipcRenderer.invoke(IpcChannels.NEW_WALLPAPER_DRAFT, source),
    capturePreview: (token: string): Promise<string> =>
      ipcRenderer.invoke(IpcChannels.NEW_WALLPAPER_CAPTURE, token),
    choosePreview: (token: string, picture?: string): Promise<string | null> =>
      ipcRenderer.invoke(IpcChannels.NEW_WALLPAPER_PREVIEW, token, picture),
    create: (request: NewWallpaperRequest): Promise<NewWallpaperResult> =>
      ipcRenderer.invoke(IpcChannels.NEW_WALLPAPER_CREATE, request),
    discard: (token: string): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.NEW_WALLPAPER_DISCARD, token)
  },

  wallpaper: {
    apply: (options: ApplyWallpaperOptions): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.WALLPAPER_APPLY, options),
    refresh: (id: string, patch: Partial<WallpaperMeta>): Promise<string[]> =>
      ipcRenderer.invoke(IpcChannels.WALLPAPER_REFRESH, id, patch),
    getAssignments: (): Promise<ScreenAssignment[]> =>
      ipcRenderer.invoke(IpcChannels.WALLPAPER_GET_ASSIGNMENTS),
    getTargets: (): Promise<ScreenTarget[]> =>
      ipcRenderer.invoke(IpcChannels.WALLPAPER_GET_TARGETS),
    setSplit: (screen: ScreenTarget, split: SplitScreen | null): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.WALLPAPER_SET_SPLIT, screen, split),
    showSplit: (screen: ScreenTarget): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.WALLPAPER_SHOW_SPLIT, screen),
    showSpan: (wallpaperId: string, screens: ScreenTarget[]): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.WALLPAPER_SHOW_SPAN, wallpaperId, screens),
    testLaunch: (wallpaperId: string, screen?: ScreenTarget): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.WALLPAPER_TEST_LAUNCH, wallpaperId, screen),
    generateThumbnail: (wallpaperId: string): Promise<WallpaperMeta> =>
      ipcRenderer.invoke(IpcChannels.WALLPAPER_GENERATE_THUMBNAIL, wallpaperId),
    pickThumbnail: (wallpaperId: string): Promise<WallpaperMeta | null> =>
      ipcRenderer.invoke(IpcChannels.WALLPAPER_PICK_THUMBNAIL, wallpaperId),
    deleteThumbnail: (wallpaperId: string): Promise<WallpaperMeta> =>
      ipcRenderer.invoke(IpcChannels.WALLPAPER_DELETE_THUMBNAIL, wallpaperId)
  },

  lwe: {
    status: (): Promise<LweStatus> =>
      ipcRenderer.invoke(IpcChannels.LWE_STATUS),
    detectDistro: (): Promise<LinuxDistro> =>
      ipcRenderer.invoke(IpcChannels.LWE_DETECT_DISTRO),
    installDeps: (): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.LWE_INSTALL_DEPS),
    libnodeNeeded: (): Promise<boolean> =>
      ipcRenderer.invoke(IpcChannels.LWE_LIBNODE_NEEDED),
    installLibnode: (): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.LWE_INSTALL_LIBNODE),
    install: (): Promise<LweStatus> =>
      ipcRenderer.invoke(IpcChannels.LWE_INSTALL),
    prebuiltTarget: (): Promise<LwePrebuiltTarget> =>
      ipcRenderer.invoke(IpcChannels.LWE_PREBUILT_TARGET),
    installPrebuilt: (tag?: string): Promise<LweStatus> =>
      ipcRenderer.invoke(IpcChannels.LWE_INSTALL_PREBUILT, tag),
    uninstall: (): Promise<{ ok: boolean; message: string }> =>
      ipcRenderer.invoke(IpcChannels.LWE_UNINSTALL),
    killAll: (): Promise<{ ok: boolean; message: string }> =>
      ipcRenderer.invoke(IpcChannels.LWE_KILL_ALL),
    listObjects: (wallpaperPath: string): Promise<LweSceneObject[]> =>
      ipcRenderer.invoke(IpcChannels.LWE_LIST_OBJECTS, wallpaperPath),
    hotswapSettings: (options: HotswapSettings, wallpaperPath?: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.LWE_HOTSWAP_SETTINGS, options, wallpaperPath),
    listProperties: (wallpaperPath: string): Promise<LweProperty[]> =>
      ipcRenderer.invoke(IpcChannels.LWE_LIST_PROPERTIES, wallpaperPath),
    listScreens: (): Promise<string[]> =>
      ipcRenderer.invoke(IpcChannels.LWE_LIST_SCREENS),
    mirroredScreens: (): Promise<string[]> =>
      ipcRenderer.invoke(IpcChannels.LWE_MIRRORED_SCREENS),
    spanSupported: (): Promise<boolean> =>
      ipcRenderer.invoke(IpcChannels.LWE_SPAN_SUPPORTED),
    inputFiles: (): Promise<{ screen: string; path: string }[]> =>
      ipcRenderer.invoke(IpcChannels.LWE_INPUT_FILES),
    wallpaperStamp: (wallpaperPath: string): Promise<string> => ipcRenderer.invoke(IpcChannels.LWE_WALLPAPER_STAMP, wallpaperPath),
    videoDuration: (wallpaperPath: string, projectFile?: string): Promise<number | null> =>
      ipcRenderer.invoke(IpcChannels.LWE_VIDEO_DURATION, wallpaperPath, projectFile),
    listAudioObjects: (wallpaperPath: string): Promise<LweAudioObject[]> =>
      ipcRenderer.invoke(IpcChannels.LWE_LIST_AUDIO_OBJECTS, wallpaperPath),
    listEffects: (wallpaperPath: string): Promise<LweSceneEffect[]> =>
      ipcRenderer.invoke(IpcChannels.LWE_LIST_EFFECTS, wallpaperPath),
    listAudioInputs: (): Promise<AudioInputDevice[]> => ipcRenderer.invoke(IpcChannels.LWE_LIST_AUDIO_INPUTS),
    listFonts: (wallpaperPath: string): Promise<LweFontNeed[]> =>
      ipcRenderer.invoke(IpcChannels.LWE_LIST_FONTS, wallpaperPath),
    listApplications: (): Promise<DesktopApplication[]> =>
      ipcRenderer.invoke(IpcChannels.LWE_LIST_APPLICATIONS),
    pickShortcutPath: (kind: 'file' | 'directory'): Promise<string | null> =>
      ipcRenderer.invoke(IpcChannels.LWE_PICK_SHORTCUT_PATH, kind)
  },

  schedule: {
    getAll: (): Promise<ScheduleRule[]> => ipcRenderer.invoke(IpcChannels.SCHEDULE_GET_ALL),
    save: (rule: Omit<ScheduleRule, 'id'> & { id?: string }): Promise<ScheduleRule> =>
      ipcRenderer.invoke(IpcChannels.SCHEDULE_SAVE, rule),
    delete: (id: string): Promise<{ ok: boolean }> => ipcRenderer.invoke(IpcChannels.SCHEDULE_DELETE, id),
    run: (id: string): Promise<{ ok: boolean }> => ipcRenderer.invoke(IpcChannels.SCHEDULE_RUN, id)
  },

  appRules: {
    getAll: (): Promise<AppRule[]> => ipcRenderer.invoke(IpcChannels.APP_RULES_GET_ALL),
    save: (rule: Omit<AppRule, 'id'> & { id?: string }): Promise<AppRule> =>
      ipcRenderer.invoke(IpcChannels.APP_RULES_SAVE, rule),
    delete: (id: string): Promise<{ ok: boolean }> => ipcRenderer.invoke(IpcChannels.APP_RULES_DELETE, id),
    active: (): Promise<string[]> => ipcRenderer.invoke(IpcChannels.APP_RULES_ACTIVE),
    audioAvailable: (): Promise<boolean> => ipcRenderer.invoke(IpcChannels.APP_RULES_AUDIO_AVAILABLE)
  },

  profiles: {
    getAll: (): Promise<Profile[]> => ipcRenderer.invoke(IpcChannels.PROFILES_GET_ALL),
    capture: (name: string): Promise<Profile> => ipcRenderer.invoke(IpcChannels.PROFILES_CAPTURE, name),
    delete: (id: string): Promise<{ ok: boolean; disabled: number }> => ipcRenderer.invoke(IpcChannels.PROFILES_DELETE, id),
    apply: (id: string): Promise<{ ok: boolean }> => ipcRenderer.invoke(IpcChannels.PROFILES_APPLY, id)
  },

  backup: {
    item: (itemId: string): Promise<{ ok: boolean; alreadyBackedUp: boolean; unsubscribed: boolean }> =>
      ipcRenderer.invoke(IpcChannels.BACKUP_ITEM, itemId),
    selection: (
      itemIds: string[]
    ): Promise<{ backedUp: number; alreadyBackedUp: number; failed: number; unsubscribed: number; reason?: string }> =>
      ipcRenderer.invoke(IpcChannels.BACKUP_SELECTION, itemIds),
    scan: (): Promise<{
      imported: number
      skipped: number
      linked: number
      removed: number
      unlinked: number
      previewsFixed: number
      corrupted: string[]
    }> => ipcRenderer.invoke(IpcChannels.BACKUP_SCAN),
    remove: (itemIds: string[]): Promise<{ removed: number; failed: number; keptDirs: string[]; reason?: string }> =>
      ipcRenderer.invoke(IpcChannels.BACKUP_REMOVE, itemIds)
  },

  videoTools: {
    status: (): Promise<VideoToolsStatus> => ipcRenderer.invoke(IpcChannels.VIDEO_TOOLS_STATUS),
    download: (): Promise<{ ok: boolean }> => ipcRenderer.invoke(IpcChannels.VIDEO_TOOLS_DOWNLOAD),
    remove: (): Promise<{ ok: boolean }> => ipcRenderer.invoke(IpcChannels.VIDEO_TOOLS_REMOVE),
    probe: (itemId: string): Promise<VideoProbe> => ipcRenderer.invoke(IpcChannels.VIDEO_TOOLS_PROBE, itemId),
    start: (itemId: string, options: OptimizeOptions): Promise<OptimizeResult> =>
      ipcRenderer.invoke(IpcChannels.VIDEO_TOOLS_START, itemId, options),
    cancel: (): Promise<{ ok: boolean }> => ipcRenderer.invoke(IpcChannels.VIDEO_TOOLS_CANCEL),
    finish: (itemId: string, keep: boolean): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.VIDEO_TOOLS_FINISH, itemId, keep),
    getSettings: (): Promise<VideoToolSettings> => ipcRenderer.invoke(IpcChannels.VIDEO_TOOLS_GET_SETTINGS),
    setSettings: (settings: VideoToolSettings): Promise<VideoToolSettings> =>
      ipcRenderer.invoke(IpcChannels.VIDEO_TOOLS_SET_SETTINGS, settings),
    quick: (ids: string[], trim?: boolean): Promise<QuickReport> =>
      ipcRenderer.invoke(IpcChannels.VIDEO_TOOLS_QUICK, ids, trim),
    quickTrims: (ids: string[]): Promise<QuickTrim[]> => ipcRenderer.invoke(IpcChannels.VIDEO_TOOLS_QUICK_TRIMS, ids)
  },

  desktopIcons: {
    setEnabled: (enabled: boolean): Promise<{ ok: boolean; enabled: boolean }> =>
      ipcRenderer.invoke(IpcChannels.DESKTOP_ICONS_SET_ENABLED, enabled),
    getEnabled: (): Promise<boolean> =>
      ipcRenderer.invoke(IpcChannels.DESKTOP_ICONS_GET_ENABLED),
    setAuto: (auto: boolean): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.DESKTOP_ICONS_SET_AUTO, auto),
    getAuto: (): Promise<boolean> =>
      ipcRenderer.invoke(IpcChannels.DESKTOP_ICONS_GET_AUTO),
    setAfterQuit: (keep: boolean): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.DESKTOP_ICONS_SET_AFTER_QUIT, keep),
    getAfterQuit: (): Promise<boolean> =>
      ipcRenderer.invoke(IpcChannels.DESKTOP_ICONS_GET_AFTER_QUIT),
    getStatus: (): Promise<DesktopIconsStatus> => ipcRenderer.invoke(IpcChannels.DESKTOP_ICONS_GET_STATUS),
    installDeps: (): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke(IpcChannels.DESKTOP_ICONS_INSTALL_DEPS)
  },

  fonts: {
    list: (): Promise<UserFont[]> => ipcRenderer.invoke(IpcChannels.FONTS_LIST),
    add: (): Promise<{ added: string[]; rejected: string[]; fonts: UserFont[] }> =>
      ipcRenderer.invoke(IpcChannels.FONTS_ADD),
    remove: (name: string): Promise<UserFont[]> => ipcRenderer.invoke(IpcChannels.FONTS_REMOVE, name)
  },

  updates: {
    status: (): Promise<UpdateStatus> => ipcRenderer.invoke(IpcChannels.UPDATES_STATUS),
    setChecks: (checks: UpdateChecks): Promise<UpdateStatus> =>
      ipcRenderer.invoke(IpcChannels.UPDATES_SET_CHECKS, checks),
    check: (): Promise<UpdateStatus> => ipcRenderer.invoke(IpcChannels.UPDATES_CHECK),
    dismiss: (target: UpdateTarget, version: string, forever = false): Promise<UpdateStatus> =>
      ipcRenderer.invoke(IpcChannels.UPDATES_DISMISS, target, version, forever),
    versions: (target: UpdateTarget): Promise<ReleaseChoice[]> =>
      ipcRenderer.invoke(IpcChannels.UPDATES_VERSIONS, target),
    installApp: (tag?: string): Promise<UpdateStatus> => ipcRenderer.invoke(IpcChannels.UPDATES_INSTALL_APP, tag),
    restart: (): Promise<void> => ipcRenderer.invoke(IpcChannels.UPDATES_RESTART)
  },

  graphics: {
    warning: (): Promise<GraphicsWarning | null> => ipcRenderer.invoke(IpcChannels.GRAPHICS_WARNING),
    installNvidia: (): Promise<{ ok: boolean; message: string }> =>
      ipcRenderer.invoke(IpcChannels.GRAPHICS_INSTALL_NVIDIA)
  },

  workshopAcf: {
    check: (): Promise<StaleAcfReport> => ipcRenderer.invoke(IpcChannels.WORKSHOP_ACF_CHECK),
    clear: (): Promise<StaleAcfClearResult> => ipcRenderer.invoke(IpcChannels.WORKSHOP_ACF_CLEAR)
  },
  workshopLock: {
    get: (): Promise<WorkshopLockState> => ipcRenderer.invoke(IpcChannels.WORKSHOP_LOCK_GET),
    setEnabled: (enabled: boolean): Promise<WorkshopLockState> =>
      ipcRenderer.invoke(IpcChannels.WORKSHOP_LOCK_SET_ENABLED, enabled),
    lock: (): Promise<WorkshopLockState> => ipcRenderer.invoke(IpcChannels.WORKSHOP_LOCK_LOCK),
    unlock: (): Promise<WorkshopLockState> => ipcRenderer.invoke(IpcChannels.WORKSHOP_LOCK_UNLOCK),
    dismiss: (id?: string): Promise<WorkshopLockState> => ipcRenderer.invoke(IpcChannels.WORKSHOP_LOCK_DISMISS, id)
  },

  diagnostics: {
    collect: (target?: {
      wallpaperId: string
      screen: string
    }): Promise<{ status: 'saved'; path: string } | { status: 'cancelled' | 'no-engine' }> =>
      ipcRenderer.invoke(IpcChannels.DIAGNOSTICS_COLLECT, target),
    resetCrashes: (): Promise<number> => ipcRenderer.invoke(IpcChannels.DIAGNOSTICS_RESET_CRASHES)
  },

  editor: {
    status: (): Promise<EditorStatus> => ipcRenderer.invoke(IpcChannels.EDITOR_STATUS),
    launch: (): Promise<{ ok: boolean; message?: string }> => ipcRenderer.invoke(IpcChannels.EDITOR_LAUNCH)
  },

  gnomeExtension: {
    status: (): Promise<GnomeExtensionStatus> => ipcRenderer.invoke(IpcChannels.GNOME_EXTENSION_STATUS),
    install: (): Promise<{ ok: boolean; message: string; status: GnomeExtensionStatus }> =>
      ipcRenderer.invoke(IpcChannels.GNOME_EXTENSION_INSTALL)
  },

  shell: {
    openWithDefault: (filePath: string): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke(IpcChannels.SHELL_OPEN_WITH_DEFAULT, filePath),
    openPath: (targetPath: string): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke(IpcChannels.SHELL_OPEN_PATH, targetPath),
    openPaths: (targetPaths: string[]): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke(IpcChannels.SHELL_OPEN_PATHS, targetPaths),
    openExternal: (url: string): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke(IpcChannels.SHELL_OPEN_EXTERNAL, url)
  },

  on: {
    lanSyncStatus: subscription<LanSyncStatus>(IpcChannels.EVENT_LAN_SYNC_STATUS),
    playlistsSynced: subscription<void>(IpcChannels.EVENT_PLAYLISTS_SYNCED),
    hotkeysChanged: subscription<HotkeyState>(IpcChannels.EVENT_HOTKEYS_CHANGED),
    downloadProgress: subscription<DownloadProgressEvent>(IpcChannels.EVENT_DOWNLOAD_PROGRESS),
    steamStatus: subscription<boolean>(IpcChannels.EVENT_STEAM_STATUS),
    lweInstallProgress: subscription<LweInstallProgress>(IpcChannels.EVENT_LWE_INSTALL_PROGRESS),
    verifyProgress: subscription<VerifyProgressEvent>(IpcChannels.EVENT_VERIFY_PROGRESS),
    repairProgress: subscription<VerifyProgressEvent>(IpcChannels.EVENT_REPAIR_PROGRESS),
    editorCommand: subscription<EditorCommand>(IpcChannels.EVENT_EDITOR_COMMAND),
    openPublish: subscription<string>(IpcChannels.EVENT_OPEN_PUBLISH),
    publishProgress: subscription<PublishProgress>(IpcChannels.EVENT_WORKSHOP_PUBLISH_PROGRESS),
    videoToolsProgress: subscription<OptimizeProgress>(IpcChannels.EVENT_VIDEO_TOOLS_PROGRESS),
    videoToolsQuick: subscription<QuickProgress>(IpcChannels.EVENT_VIDEO_TOOLS_QUICK),
    backupProgress: subscription<BackupProgressEvent>(IpcChannels.EVENT_BACKUP_PROGRESS),
    playlistStateChanged: subscription<PlaylistPlaybackState[]>(IpcChannels.EVENT_PLAYLIST_STATE_CHANGED),
    votedIdsChanged: subscription<string[]>(IpcChannels.EVENT_VOTED_IDS_CHANGED),
    dislikedIdsChanged: subscription<string[]>(IpcChannels.EVENT_DISLIKED_IDS_CHANGED),
    favoriteIdsChanged: subscription<string[]>(IpcChannels.EVENT_FAVORITE_IDS_CHANGED),
    favoriteStatusChanged: subscription<FavoriteStatus>(IpcChannels.EVENT_FAVORITE_STATUS_CHANGED),
    failedVotesChanged: subscription<Record<string, string>>(IpcChannels.EVENT_FAILED_VOTES_CHANGED),
    votesLost: subscription<VotesLost>(IpcChannels.EVENT_VOTES_LOST),
    subscriptionChanged: subscription<SubscriptionChange>(IpcChannels.EVENT_SUBSCRIPTION_CHANGED),
    libraryChanged: subscription<void>(IpcChannels.EVENT_LIBRARY_CHANGED),
    displayChanged: subscription<void>(IpcChannels.EVENT_DISPLAY_CHANGED),
    wallpaperCrashed: subscription<CrashEvent>(IpcChannels.EVENT_WALLPAPER_CRASHED),
    scheduleFired: subscription<string>(IpcChannels.EVENT_SCHEDULE_FIRED),
    appRule: subscription<{ name: string; state: 'started' | 'ended' | 'restoreFailed' | 'failed' }>(IpcChannels.EVENT_APP_RULE),
    updateStatus: subscription<UpdateStatus>(IpcChannels.EVENT_UPDATE_STATUS),
    workshopLock: subscription<WorkshopLockState>(IpcChannels.EVENT_WORKSHOP_LOCK)
  }
}

contextBridge.exposeInMainWorld('electronAPI', api)

export type ElectronAPI = typeof api
