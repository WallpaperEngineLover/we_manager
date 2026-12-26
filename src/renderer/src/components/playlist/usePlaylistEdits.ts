import { useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Playlist, PlaylistSettings, PlaylistItemPatch } from '@shared/types'

export function usePlaylistEdits(playlist: Playlist | null) {
  const queryClient = useQueryClient()
  const drag = useRef<{ from: number | null; to: number | null }>({ from: null, to: null })

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ['playlists'] })
  }

  async function updateSettings(patch: Partial<PlaylistSettings>) {
    if (!playlist) return
    await window.electronAPI.playlist.updateSettings(playlist.id, patch)
    refresh()
  }

  async function addItems(wallpaperIds: string[]) {
    if (!playlist) return
    await window.electronAPI.playlist.addItems(playlist.id, wallpaperIds)
    refresh()
  }

  async function removeItem(wallpaperId: string) {
    if (!playlist) return
    await window.electronAPI.playlist.removeItems(playlist.id, [wallpaperId])
    refresh()
  }

  async function updateItem(wallpaperId: string, patch: PlaylistItemPatch) {
    if (!playlist) return
    await window.electronAPI.playlist.updateItem(playlist.id, wallpaperId, patch)
    refresh()
  }

  async function drop() {
    const { from, to } = drag.current
    dragEnd()
    if (!playlist || from === null || to === null || from === to) return
    const order = playlist.items.map((i) => i.wallpaperId)
    const [moved] = order.splice(from, 1)
    order.splice(to, 0, moved)
    await window.electronAPI.playlist.reorderItems(playlist.id, order)
    refresh()
  }

  // a drag let go outside the list leaves nothing behind for a later drop of files from outside
  function dragEnd() {
    drag.current = { from: null, to: null }
  }

  return {
    updateSettings,
    addItems,
    removeItem,
    updateItem,
    dragStart: (index: number) => { drag.current.from = index },
    dragOver: (index: number) => { drag.current.to = index },
    drop,
    dragEnd
  }
}
