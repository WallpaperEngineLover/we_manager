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
  WallpaperEnvironment,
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
  ReleaseChoice,
  UpdateChecks,
  UpdateStatus,
  DesktopIconsStatus,
  GraphicsWarning,
  WorkshopLockState,
  StaleAcfReport,
  StaleAcfClearResult,
  UpdateTarget
} from '../shared/types'
import type { FolderPlaylist, FolderRestore, PlaylistExportResult, PlaylistFileKind, PlaylistImportResult } from '../shared/playlistFile'
import type { LanServerInfo, LanSyncSettings, LanSyncStatus } from '../shared/lanSync'

import type { EditorCommand, EditUploadResult } from '../shared/editorCommand'
import type { PublishInspection, PublishProgress, PublishRequest, PublishResult } from '../shared/workshop-publish'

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
    getSubscribedItems: (): Promise<string[]> =>
      ipcRenderer.invoke(IpcChannels.STEAM_GET_SUBSCRIBED),
    downloadInfo: (itemId: string): Promise<DownloadProgressEvent | null> =>
      ipcRenderer.invoke(IpcChannels.STEAM_DOWNLOAD_INFO, itemId),
    itemState: (itemId: string): Promise<number> =>
      ipcRenderer.invoke(IpcChannels.STEAM_ITEM_STATE, itemId),
    vote: (itemId: string, voteUp: boolean): Promise<{ ok: boolean; confirmed: boolean }> =>
      ipcRenderer.invoke(IpcChannels.STEAM_VOTE, itemId, voteUp),
    openWorkshopItem: (itemId: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.STEAM_OPEN_WORKSHOP, itemId),
    getVotedIds: (): Promise<string[]> =>
      ipcRenderer.invoke(IpcChannels.STEAM_GET_VOTED_IDS),
    getDislikedIds: (): Promise<string[]> =>
      ipcRenderer.invoke(IpcChannels.STEAM_GET_DISLIKED_IDS),
    getFailedVotes: (): Promise<Record<string, string>> =>
      ipcRenderer.invoke(IpcChannels.STEAM_GET_FAILED_VOTES),
    checkVote: (itemId: string): Promise<boolean | null> =>
      ipcRenderer.invoke(IpcChannels.STEAM_CHECK_VOTE, itemId),
    favorite: (itemId: string, add: boolean): Promise<{ ok: boolean; confirmed: boolean }> =>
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
    delete: (id: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.LIBRARY_DELETE, id),
    addTag: (id: string, tag: string): Promise<WallpaperMeta | null> =>
      ipcRenderer.invoke(IpcChannels.LIBRARY_ADD_TAG, id, tag),
    removeTag: (id: string, tag: string): Promise<WallpaperMeta | null> =>
      ipcRenderer.invoke(IpcChannels.LIBRARY_REMOVE_TAG, id, tag),
    getTags: (): Promise<string[]> => ipcRenderer.invoke(IpcChannels.LIBRARY_GET_TAGS),
    search: (query: string): Promise<WallpaperMeta[]> =>
      ipcRenderer.invoke(IpcChannels.LIBRARY_SEARCH, query),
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
    ): Promise<{ done: number; alreadyThere: number; failed: { id: string; title: string; reason: string }[] }> =>
      ipcRenderer.invoke(IpcChannels.LIBRARY_TRANSFER, ids, libraryPath, mode)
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
    getAutostartSupported: (): Promise<boolean> =>
      ipcRenderer.invoke(IpcChannels.CONFIG_GET_AUTOSTART_SUPPORTED),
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
  },
  playlist: {
    findFolderPlaylists: (): Promise<FolderPlaylist[]> => ipcRenderer.invoke(IpcChannels.PLAYLIST_FIND_FOLDERS),
    restoreFolderPlaylists: (removeFolders: boolean): Promise<FolderRestore> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_RESTORE_FOLDERS, removeFolders),
    importFile: (): Promise<PlaylistImportResult | null> => ipcRenderer.invoke(IpcChannels.PLAYLIST_IMPORT_FILE),
    exportFile: (id: string, format: PlaylistFileKind): Promise<PlaylistExportResult | null> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_EXPORT_FILE, id, format),
    getAll: (): Promise<Playlist[]> => ipcRenderer.invoke(IpcChannels.PLAYLIST_GET_ALL),
    getOne: (id: string): Promise<Playlist | null> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_GET_ONE, id),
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
      patch: { volume?: number; durationSec?: number; endMinute?: number }
    ): Promise<Playlist | null> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_UPDATE_ITEM, id, wallpaperId, patch),
    start: (id: string, screen?: ScreenTarget): Promise<PlaylistPlaybackState[]> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_START, id, screen),
    playItem: (id: string, wallpaperId: string, screen?: ScreenTarget): Promise<PlaylistPlaybackState[]> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_PLAY_ITEM, id, wallpaperId, screen),
    stop: (screen?: ScreenTarget): Promise<PlaylistPlaybackState[]> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_STOP, screen),
    pause: (screen?: ScreenTarget): Promise<PlaylistPlaybackState[]> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_PAUSE, screen),
    resume: (screen?: ScreenTarget): Promise<PlaylistPlaybackState[]> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_RESUME, screen),
    next: (screen?: ScreenTarget): Promise<PlaylistPlaybackState[]> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_NEXT, screen),
    previous: (screen?: ScreenTarget): Promise<PlaylistPlaybackState[]> =>
      ipcRenderer.invoke(IpcChannels.PLAYLIST_PREVIOUS, screen),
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
    apply: (options: ApplyWallpaperOptions): Promise<{ ok: boolean; appliedPath: string }> =>
      ipcRenderer.invoke(IpcChannels.WALLPAPER_APPLY, options),
    getActive: (): Promise<WallpaperMeta | null> =>
      ipcRenderer.invoke(IpcChannels.WALLPAPER_GET_ACTIVE),
    getAssignments: (): Promise<ScreenAssignment[]> =>
      ipcRenderer.invoke(IpcChannels.WALLPAPER_GET_ASSIGNMENTS),
    getTargets: (): Promise<ScreenTarget[]> =>
      ipcRenderer.invoke(IpcChannels.WALLPAPER_GET_TARGETS),
    stop: (screen?: ScreenTarget): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.WALLPAPER_STOP, screen),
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
      ipcRenderer.invoke(IpcChannels.WALLPAPER_DELETE_THUMBNAIL, wallpaperId),
    detectEnvironment: (): Promise<WallpaperEnvironment> =>
      ipcRenderer.invoke(IpcChannels.WALLPAPER_DETECT_ENV)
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
    launch: (wallpaperPath: string, options?: { screen?: ScreenTarget; fps?: number }): Promise<{ ok: boolean; running: boolean }> =>
      ipcRenderer.invoke(IpcChannels.LWE_LAUNCH, wallpaperPath, options),
    stop: (): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.LWE_STOP),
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
    ): Promise<{ backedUp: number; alreadyBackedUp: number; failed: number; unsubscribed: number }> =>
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
    remove: (itemIds: string[]): Promise<{ removed: number; failed: number; keptDirs: string[] }> =>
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
    openInFileManager: (folderPath: string): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke(IpcChannels.SHELL_OPEN_IN_FILE_MANAGER, folderPath),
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
    lanSyncStatus: (cb: (status: LanSyncStatus) => void): (() => void) => {
      const listener = (_: Electron.IpcRendererEvent, status: LanSyncStatus) => { cb(status) }
      ipcRenderer.on(IpcChannels.EVENT_LAN_SYNC_STATUS, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_LAN_SYNC_STATUS, listener)
    },
    playlistsSynced: (cb: () => void): (() => void) => {
      const listener = () => { cb() }
      ipcRenderer.on(IpcChannels.EVENT_PLAYLISTS_SYNCED, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_PLAYLISTS_SYNCED, listener)
    },
    hotkeysChanged: (cb: (state: HotkeyState) => void): (() => void) => {
      const listener = (_: Electron.IpcRendererEvent, state: HotkeyState) => { cb(state) }
      ipcRenderer.on(IpcChannels.EVENT_HOTKEYS_CHANGED, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_HOTKEYS_CHANGED, listener)
    },
    downloadProgress: (cb: (info: DownloadProgressEvent) => void): (() => void) => {
      const listener = (_: Electron.IpcRendererEvent, info: DownloadProgressEvent) => { cb(info) }
      ipcRenderer.on(IpcChannels.EVENT_DOWNLOAD_PROGRESS, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_DOWNLOAD_PROGRESS, listener)
    },
    wallpaperImported: (cb: (meta: WallpaperMeta) => void): (() => void) => {
      const listener = (_: Electron.IpcRendererEvent, meta: WallpaperMeta) => { cb(meta) }
      ipcRenderer.on(IpcChannels.EVENT_WALLPAPER_IMPORTED, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_WALLPAPER_IMPORTED, listener)
    },
    steamStatus: (cb: (running: boolean) => void): (() => void) => {
      const listener = (_: Electron.IpcRendererEvent, running: boolean) => { cb(running) }
      ipcRenderer.on(IpcChannels.EVENT_STEAM_STATUS, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_STEAM_STATUS, listener)
    },
    lweInstallProgress: (cb: (progress: LweInstallProgress) => void): (() => void) => {
      const listener = (_: Electron.IpcRendererEvent, progress: LweInstallProgress) => { cb(progress) }
      ipcRenderer.on(IpcChannels.EVENT_LWE_INSTALL_PROGRESS, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_LWE_INSTALL_PROGRESS, listener)
    },
    verifyProgress: (cb: (progress: VerifyProgressEvent) => void): (() => void) => {
      const listener = (_: Electron.IpcRendererEvent, progress: VerifyProgressEvent) => { cb(progress) }
      ipcRenderer.on(IpcChannels.EVENT_VERIFY_PROGRESS, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_VERIFY_PROGRESS, listener)
    },
    repairProgress: (cb: (progress: VerifyProgressEvent) => void): (() => void) => {
      const listener = (_: Electron.IpcRendererEvent, progress: VerifyProgressEvent) => { cb(progress) }
      ipcRenderer.on(IpcChannels.EVENT_REPAIR_PROGRESS, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_REPAIR_PROGRESS, listener)
    },
    editorCommand: (cb: (command: EditorCommand) => void): (() => void) => {
      const listener = (_: Electron.IpcRendererEvent, command: EditorCommand) => { cb(command) }
      ipcRenderer.on(IpcChannels.EVENT_EDITOR_COMMAND, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_EDITOR_COMMAND, listener)
    },
    openPublish: (cb: (folder: string) => void): (() => void) => {
      const listener = (_: Electron.IpcRendererEvent, folder: string) => { cb(folder) }
      ipcRenderer.on(IpcChannels.EVENT_OPEN_PUBLISH, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_OPEN_PUBLISH, listener)
    },
    publishProgress: (cb: (progress: PublishProgress) => void): (() => void) => {
      const listener = (_: Electron.IpcRendererEvent, progress: PublishProgress) => { cb(progress) }
      ipcRenderer.on(IpcChannels.EVENT_WORKSHOP_PUBLISH_PROGRESS, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_WORKSHOP_PUBLISH_PROGRESS, listener)
    },
    videoToolsProgress: (cb: (progress: OptimizeProgress) => void): (() => void) => {
      const listener = (_: Electron.IpcRendererEvent, progress: OptimizeProgress) => { cb(progress) }
      ipcRenderer.on(IpcChannels.EVENT_VIDEO_TOOLS_PROGRESS, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_VIDEO_TOOLS_PROGRESS, listener)
    },
    videoToolsQuick: (cb: (progress: QuickProgress) => void): (() => void) => {
      const listener = (_: Electron.IpcRendererEvent, progress: QuickProgress) => { cb(progress) }
      ipcRenderer.on(IpcChannels.EVENT_VIDEO_TOOLS_QUICK, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_VIDEO_TOOLS_QUICK, listener)
    },
    backupProgress: (cb: (progress: BackupProgressEvent) => void): (() => void) => {
      const listener = (_: Electron.IpcRendererEvent, progress: BackupProgressEvent) => { cb(progress) }
      ipcRenderer.on(IpcChannels.EVENT_BACKUP_PROGRESS, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_BACKUP_PROGRESS, listener)
    },
    playlistStateChanged: (cb: (states: PlaylistPlaybackState[]) => void): (() => void) => {
      const listener = (_: Electron.IpcRendererEvent, states: PlaylistPlaybackState[]) => { cb(states) }
      ipcRenderer.on(IpcChannels.EVENT_PLAYLIST_STATE_CHANGED, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_PLAYLIST_STATE_CHANGED, listener)
    },
    votedIdsChanged: (cb: (ids: string[]) => void): (() => void) => {
      const listener = (_: Electron.IpcRendererEvent, ids: string[]) => { cb(ids) }
      ipcRenderer.on(IpcChannels.EVENT_VOTED_IDS_CHANGED, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_VOTED_IDS_CHANGED, listener)
    },
    dislikedIdsChanged: (cb: (ids: string[]) => void): (() => void) => {
      const listener = (_: Electron.IpcRendererEvent, ids: string[]) => { cb(ids) }
      ipcRenderer.on(IpcChannels.EVENT_DISLIKED_IDS_CHANGED, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_DISLIKED_IDS_CHANGED, listener)
    },
    favoriteIdsChanged: (cb: (ids: string[]) => void): (() => void) => {
      const listener = (_: Electron.IpcRendererEvent, ids: string[]) => { cb(ids) }
      ipcRenderer.on(IpcChannels.EVENT_FAVORITE_IDS_CHANGED, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_FAVORITE_IDS_CHANGED, listener)
    },
    favoriteStatusChanged: (cb: (status: FavoriteStatus) => void): (() => void) => {
      const listener = (_: Electron.IpcRendererEvent, status: FavoriteStatus) => { cb(status) }
      ipcRenderer.on(IpcChannels.EVENT_FAVORITE_STATUS_CHANGED, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_FAVORITE_STATUS_CHANGED, listener)
    },
    failedVotesChanged: (cb: (failed: Record<string, string>) => void): (() => void) => {
      const listener = (_: Electron.IpcRendererEvent, failed: Record<string, string>) => { cb(failed) }
      ipcRenderer.on(IpcChannels.EVENT_FAILED_VOTES_CHANGED, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_FAILED_VOTES_CHANGED, listener)
    },
    libraryChanged: (cb: () => void): (() => void) => {
      const listener = () => { cb() }
      ipcRenderer.on(IpcChannels.EVENT_LIBRARY_CHANGED, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_LIBRARY_CHANGED, listener)
    },
    displayChanged: (cb: () => void): (() => void) => {
      const listener = () => { cb() }
      ipcRenderer.on(IpcChannels.EVENT_DISPLAY_CHANGED, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_DISPLAY_CHANGED, listener)
    },
    wallpaperCrashed: (cb: (event: CrashEvent) => void): (() => void) => {
      const listener = (_: Electron.IpcRendererEvent, event: CrashEvent) => { cb(event) }
      ipcRenderer.on(IpcChannels.EVENT_WALLPAPER_CRASHED, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_WALLPAPER_CRASHED, listener)
    },
    scheduleFired: (cb: (ruleName: string) => void): (() => void) => {
      const listener = (_: Electron.IpcRendererEvent, ruleName: string) => { cb(ruleName) }
      ipcRenderer.on(IpcChannels.EVENT_SCHEDULE_FIRED, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_SCHEDULE_FIRED, listener)
    },
    appRule: (cb: (event: { name: string; state: 'started' | 'ended' | 'restoreFailed' | 'failed' }) => void): (() => void) => {
      const listener = (_: Electron.IpcRendererEvent, event: { name: string; state: 'started' | 'ended' | 'restoreFailed' | 'failed' }) => { cb(event) }
      ipcRenderer.on(IpcChannels.EVENT_APP_RULE, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_APP_RULE, listener)
    },
    updateStatus: (cb: (status: UpdateStatus) => void): (() => void) => {
      const listener = (_: Electron.IpcRendererEvent, status: UpdateStatus) => { cb(status) }
      ipcRenderer.on(IpcChannels.EVENT_UPDATE_STATUS, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_UPDATE_STATUS, listener)
    },
    workshopLock: (cb: (state: WorkshopLockState) => void): (() => void) => {
      const listener = (_: Electron.IpcRendererEvent, state: WorkshopLockState) => { cb(state) }
      ipcRenderer.on(IpcChannels.EVENT_WORKSHOP_LOCK, listener)
      return () => ipcRenderer.off(IpcChannels.EVENT_WORKSHOP_LOCK, listener)
    }
  }
}

contextBridge.exposeInMainWorld('electronAPI', api)

export type ElectronAPI = typeof api
