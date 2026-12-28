import { useMemo, useState } from 'react'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { folderPathLabels } from '@shared/folderTree'
import { ipcMessage } from '@shared/ipcError'
import type { AppConfigSnapshot, EngineFlags, LweInstallProgress, WallpaperMeta } from '@shared/types'
import { t } from '../i18n'

export const configQuery = { queryKey: ['config'], queryFn: () => window.electronAPI.config.get() }

export function useConfig() {
  return useQuery(configQuery).data
}

export function patchConfig(queryClient: QueryClient, patch: Partial<AppConfigSnapshot>): void {
  queryClient.setQueryData<AppConfigSnapshot>(['config'], (old) => old && { ...old, ...patch })
}

export async function saveConfig(queryClient: QueryClient, patch: Partial<AppConfigSnapshot>, save: () => Promise<unknown>): Promise<void> {
  // a read already on its way still brings the old value, the change goes over it again
  const reading = queryClient.getQueryCache().find({ queryKey: ['config'] })?.promise
  reading?.then(() => { patchConfig(queryClient, patch) }, () => {})
  patchConfig(queryClient, patch)
  try {
    await save()
  } finally {
    void queryClient.invalidateQueries({ queryKey: ['config'] })
  }
}

/** update() builds on the newest flags, so two quick changes keep each other */
export function useEngineFlags() {
  const queryClient = useQueryClient()
  const flags: EngineFlags = useConfig()?.engineFlags ?? {}

  const replace = (next: EngineFlags): Promise<void> =>
    saveConfig(queryClient, { engineFlags: next }, () => window.electronAPI.config.setEngineFlags(next))

  const update = (patch: EngineFlags): Promise<void> =>
    replace({ ...queryClient.getQueryData<AppConfigSnapshot>(['config'])?.engineFlags, ...patch })

  return { flags, update, replace }
}

export function useConfigSection<T extends object>(
  pick: (config: AppConfigSnapshot) => T,
  save: (section: T) => unknown
): [T | null, (patch: Partial<T>) => void] {
  const queryClient = useQueryClient()
  const config = useConfig()
  const [edited, setEdited] = useState<T | null>(null)
  const section = edited ?? (config ? pick(config) : null)

  function change(patch: Partial<T>) {
    if (!section) return
    const next = { ...section, ...patch }
    setEdited(next)
    const resync = () => queryClient.invalidateQueries({ queryKey: ['config'] })
    void Promise.resolve(save(next)).then(resync, () => {
      setEdited(null)
      void resync()
    })
  }

  return [section, change]
}

const ENGINE_KEYS = ['lwe-status', 'gnome-extension', 'span-supported', 'audio-inputs', 'input-files', 'editor-status', 'lwe-libnode-needed']

export function invalidateEngine(queryClient: QueryClient): void {
  for (const key of ENGINE_KEYS) void queryClient.invalidateQueries({ queryKey: [key] })
}

export function invalidateDisplayMode(queryClient: QueryClient): void {
  for (const key of ['config', 'display-targets', 'screen-assignments', 'playlist-playback-state']) void queryClient.invalidateQueries({ queryKey: [key] })
}

/** After a scan: it also takes what is gone out of playlists and folders */
export function invalidateScanned(queryClient: QueryClient): void {
  for (const key of ['library', 'playlists', 'folders']) void queryClient.invalidateQueries({ queryKey: [key] })
}

export const LWE_INSTALL_PROGRESS_KEY = ['lwe-install-progress']

export function useLweInstallProgress() {
  const queryClient = useQueryClient()
  const { data: progress = null } = useQuery<LweInstallProgress | null>({
    queryKey: LWE_INSTALL_PROGRESS_KEY,
    queryFn: () => null,
    staleTime: Infinity,
    gcTime: Infinity
  })

  function setProgress(next: LweInstallProgress | null) {
    queryClient.setQueryData(LWE_INSTALL_PROGRESS_KEY, next)
  }

  async function run(start: LweInstallProgress, install: () => Promise<unknown>, failedKey: Parameters<typeof t>[0]) {
    setProgress(start)
    try {
      await install()
    } catch (err) {
      setProgress({ stage: 'error', message: t(failedKey, { error: ipcMessage(err) }), percentage: 0 })
    } finally {
      invalidateEngine(queryClient)
    }
  }

  return { progress, setProgress, run }
}

export function useEngineInstall() {
  const { progress, run } = useLweInstallProgress()

  function install(tag?: string) {
    return run(
      { stage: 'downloading', message: t('lwe.startingDownload'), percentage: 0 },
      () => window.electronAPI.lwe.installPrebuilt(tag),
      'lwe.installFailed'
    )
  }

  return { progress, busy: progress !== null && progress.stage !== 'done' && progress.stage !== 'error', install }
}

export const lweStatusQuery = { queryKey: ['lwe-status'], queryFn: () => window.electronAPI.lwe.status() }

export function useLweInstalled(): boolean {
  return useQuery(lweStatusQuery).data?.installed ?? false
}

const allWallpapers = { queryKey: ['library'], queryFn: () => window.electronAPI.library.getAll() }

export function useAllWallpapers() {
  const { data = [] } = useQuery(allWallpapers)
  return data
}

export function useWallpaperPicker(search: string, keep: (wallpaper: WallpaperMeta) => boolean) {
  const { data: wallpapers = [], isLoading } = useQuery({
    queryKey: ['library', { sortBy: 'title', sortDir: 'asc' }],
    queryFn: () => window.electronAPI.library.getAll({ sortBy: 'title', sortDir: 'asc' })
  })
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase()
    return wallpapers.filter((w) => keep(w) && (!q || w.id === q || w.title.toLowerCase().includes(q)))
  }, [wallpapers, search, keep])
  return { matches, isLoading }
}

export function usePlaylists() {
  const { data = [] } = useQuery({
    queryKey: ['playlists'],
    queryFn: () => window.electronAPI.playlist.getAll()
  })
  return data
}

export function useProfiles() {
  const { data = [] } = useQuery({
    queryKey: ['profiles'],
    queryFn: () => window.electronAPI.profiles.getAll()
  })
  return data
}

export function useAppRules() {
  const { data = [] } = useQuery({
    queryKey: ['app-rules'],
    queryFn: () => window.electronAPI.appRules.getAll()
  })
  return data
}

const ignoringAutomute = (all: WallpaperMeta[]) =>
  all.filter((w) => w.engineFlags?.automute === false).sort((a, b) => a.title.localeCompare(b.title))

export function useAutomuteIgnored() {
  const { data = [] } = useQuery({ ...allWallpapers, select: ignoringAutomute })
  return data
}

export const PLAYBACK_STATES_KEY = ['playlist-playback-state']

export function usePlaybackStates() {
  const { data = [] } = useQuery({
    queryKey: PLAYBACK_STATES_KEY,
    queryFn: () => window.electronAPI.playlist.getState()
  })

  return data
}

export interface FolderTarget {
  id: string
  label: string
}

export interface FolderMenuState {
  hasFolder: boolean
  moveTargets: FolderTarget[]
}

export function useFolders() {
  const queryClient = useQueryClient()
  const { data: folders = [], isSuccess: foldersLoaded } = useQuery({
    queryKey: ['folders'],
    queryFn: () => window.electronAPI.folders.getAll()
  })

  const folderOfItem = useMemo(() => {
    const map = new Map<string, string>()
    for (const f of folders) {
      for (const id of f.items) map.set(id, f.id)
    }
    return map
  }, [folders])

  // invalidate rather than refetch: callers are often menus that are already unmounting
  const refetchFolders = () => queryClient.invalidateQueries({ queryKey: ['folders'] })

  async function moveToFolder(folderId: string, ids: string[]): Promise<void> {
    if (ids.length === 0) return
    await window.electronAPI.folders.addItems(folderId, ids)
    void refetchFolders()
  }

  async function removeFromFolders(ids: string[]): Promise<void> {
    for (const folder of folders) {
      const members = new Set(folder.items)
      const overlap = ids.filter((id) => members.has(id))
      if (overlap.length > 0) await window.electronAPI.folders.removeItems(folder.id, overlap)
    }
    void refetchFolders()
  }

  function menuState(ids: string[]): FolderMenuState {
    const current = new Set(ids.map((id) => folderOfItem.get(id)).filter((id): id is string => !!id))
    const labels = folderPathLabels(folders)
    return {
      hasFolder: current.size > 0,
      moveTargets: folders
        .filter((f) => !(current.size === 1 && current.has(f.id)))
        .map((f) => ({ id: f.id, label: labels.get(f.id) ?? '' }))
    }
  }

  return { folders, foldersLoaded, folderOfItem, refetchFolders, moveToFolder, removeFromFolders, menuState }
}

export const UPDATE_STATUS_KEY = ['update-status']

export function useUpdateStatus() {
  return useQuery({
    queryKey: UPDATE_STATUS_KEY,
    queryFn: () => window.electronAPI.updates.status(),
    staleTime: Infinity
  }).data
}

export function useFolderPlaylists(enabled = true) {
  const { data } = useQuery({
    queryKey: ['folder-playlists'],
    queryFn: () => window.electronAPI.playlist.findFolderPlaylists(),
    staleTime: 0,
    enabled
  })
  return data ?? []
}

const CHANGED_BY_CONFIG = ['playlists', 'folders', 'folder-playlists', 'library', 'app-rules']

export function useInvalidateAfterConfigImport() {
  const queryClient = useQueryClient()
  return () => {
    for (const key of CHANGED_BY_CONFIG) void queryClient.invalidateQueries({ queryKey: [key] })
  }
}
