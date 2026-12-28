import { useQueryClient } from '@tanstack/react-query'
import type { Playlist, PlaylistSettings, PlaylistItemPatch } from '@shared/types'

export function usePlaylistEdits(playlist: Playlist | null) {
  const queryClient = useQueryClient()

  function refresh() {
    return queryClient.invalidateQueries({ queryKey: ['playlists'] })
  }

  async function updateSettings(patch: Partial<PlaylistSettings>) {
    if (!playlist) return
    await window.electronAPI.playlist.updateSettings(playlist.id, patch)
    await refresh()
  }

  async function addItems(wallpaperIds: string[]) {
    if (!playlist) return
    await window.electronAPI.playlist.addItems(playlist.id, wallpaperIds)
    void refresh()
  }

  async function removeItem(wallpaperId: string) {
    if (!playlist) return
    await window.electronAPI.playlist.removeItems(playlist.id, [wallpaperId])
    void refresh()
  }

  async function updateItem(wallpaperId: string, patch: PlaylistItemPatch) {
    if (!playlist) return
    await window.electronAPI.playlist.updateItem(playlist.id, wallpaperId, patch)
    await refresh()
  }

  async function moveItem(fromId: string, toId: string, after: boolean) {
    if (!playlist) return
    const order = playlist.items.map((i) => i.wallpaperId).filter((id) => id !== fromId)
    order.splice(order.indexOf(toId) + (after ? 1 : 0), 0, fromId)
    await window.electronAPI.playlist.reorderItems(playlist.id, order)
    void refresh()
  }

  return {
    updateSettings,
    addItems,
    removeItem,
    updateItem,
    moveItem
  }
}
