import { openStore } from '../utils/safeStore'
import { randomUUID } from 'crypto'
import type { Playlist, PlaylistItem, PlaylistSettings } from '@shared/types'
import { DEFAULT_PLAYLIST_SETTINGS, uniqueTitle } from '@shared/playlistFile'
import { findAndMutate } from '../utils/collections'

interface PlaylistStore {
  playlists: Playlist[]
}

const store = openStore<PlaylistStore>({
  name: 'playlists',
  defaults: { playlists: [] }
})

// Arrays here are never changed in place: writes clone or build a new array and saveAll swaps it in,
// so a list a caller already holds stays the list it was.
let cache: Playlist[] | null = null
const changeListeners = new Set<() => void>()

export function onPlaylistsChanged(cb: () => void): () => void {
  changeListeners.add(cb)
  return () => changeListeners.delete(cb)
}

function current(): Playlist[] {
  cache ??= store.get('playlists')
  return cache
}

function saveAll(playlists: Playlist[]): void {
  store.set('playlists', playlists)
  cache = playlists
  for (const cb of changeListeners) cb()
}

function updatePlaylist(id: string, mutate: (playlist: Playlist) => void | false): Playlist | null {
  // the cached list is never changed in place: only the playlist that changes is copied
  const playlists = current().map((p) => (p.id === id ? structuredClone(p) : p))
  const playlist = findAndMutate(playlists, id, (p) => {
    if (mutate(p) === false) return false
    p.updatedAt = Date.now()
  })
  if (playlist) saveAll(playlists)
  return playlist
}

export { saveAll as replaceAllPlaylists }

export function getAllPlaylists(): Playlist[] {
  return current()
}

export function getPlaylist(id: string): Playlist | null {
  return current().find((p) => p.id === id) ?? null
}

function insertPlaylist(title: string, settings: PlaylistSettings, items: PlaylistItem[]): Playlist {
  const now = Date.now()
  const playlist: Playlist = { id: randomUUID(), title, items, settings, createdAt: now, updatedAt: now }
  saveAll([...current(), playlist])
  return playlist
}

export function createPlaylist(title: string): Playlist {
  return insertPlaylist(title, { ...DEFAULT_PLAYLIST_SETTINGS }, [])
}

export function addPlaylist(title: string, settings: PlaylistSettings, items: PlaylistItem[]): Playlist {
  const taken = new Set(current().map((p) => p.title))
  return insertPlaylist(uniqueTitle(title, taken), settings, items)
}

export function renamePlaylist(id: string, title: string): Playlist | null {
  return updatePlaylist(id, (playlist) => {
    playlist.title = title
  })
}

export function deletePlaylist(id: string): void {
  saveAll(current().filter((p) => p.id !== id))
}

export function updatePlaylistSettings(
  id: string,
  patch: Partial<PlaylistSettings>
): Playlist | null {
  return updatePlaylist(id, (playlist) => {
    playlist.settings = { ...playlist.settings, ...patch }
  })
}

export function addItemsToPlaylist(id: string, wallpaperIds: string[]): Playlist | null {
  return updatePlaylist(id, (playlist) => {
    const existing = new Set(playlist.items.map((i) => i.wallpaperId))
    for (const wallpaperId of wallpaperIds) {
      if (!existing.has(wallpaperId)) {
        playlist.items.push({ wallpaperId })
        existing.add(wallpaperId)
      }
    }
  })
}

export function removeItemsFromPlaylist(id: string, wallpaperIds: string[]): Playlist | null {
  return updatePlaylist(id, (playlist) => {
    const remove = new Set(wallpaperIds)
    playlist.items = playlist.items.filter((i) => !remove.has(i.wallpaperId))
  })
}

export function reorderPlaylistItems(id: string, orderedWallpaperIds: string[]): Playlist | null {
  return updatePlaylist(id, (playlist) => {
    const byId = new Map(playlist.items.map((i) => [i.wallpaperId, i]))
    const reordered: PlaylistItem[] = []
    for (const wallpaperId of orderedWallpaperIds) {
      const item = byId.get(wallpaperId)
      if (item) {
        reordered.push(item)
        byId.delete(wallpaperId)
      }
    }
    reordered.push(...byId.values())
    playlist.items = reordered
  })
}

export function updatePlaylistItem(
  id: string,
  wallpaperId: string,
  patch: { volume?: number; durationSec?: number; endMinute?: number }
): Playlist | null {
  return updatePlaylist(id, (playlist) => {
    const item = playlist.items.find((i) => i.wallpaperId === wallpaperId)
    if (!item) return false
    if ('volume' in patch) item.volume = patch.volume
    if ('durationSec' in patch) item.durationSec = patch.durationSec
    if ('endMinute' in patch) item.endMinute = patch.endMinute
  })
}

export function cleanupPlaylists(validWallpaperIds: Set<string>): number {
  let removed = 0
  const playlists = current().map((playlist) => {
    const items = playlist.items.filter((i) => validWallpaperIds.has(i.wallpaperId))
    if (items.length === playlist.items.length) return playlist
    removed += playlist.items.length - items.length
    return { ...playlist, items }
  })

  if (removed > 0) {
    saveAll(playlists)
    console.log(`[Playlist] Cleanup: removed ${removed} stale item(s)`)
  }

  return removed
}
