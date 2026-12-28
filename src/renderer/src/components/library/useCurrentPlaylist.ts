import { useEffect, useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useToast } from '../common/Toast'
import { usePlaybackStates, usePlaylists } from '../../hooks/queries'
import { isDialogOpen, isEditingText } from '../../utils/dom'
import { t } from '../../i18n'

export function useCurrentPlaylist(selectedIds: Set<string>) {
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const playbackStates = usePlaybackStates()
  const currentPlaylistId =
    (playbackStates.find((s) => s.isPlaying) ?? playbackStates.find((s) => s.playlistId))?.playlistId ?? null

  const playlists = usePlaylists()
  const currentPlaylistItemIds = useMemo(() => {
    const playlist = playlists.find((p) => p.id === currentPlaylistId)
    return new Set(playlist?.items.map((item) => item.wallpaperId) ?? [])
  }, [playlists, currentPlaylistId])

  async function addToCurrentPlaylist(ids: string[]) {
    if (!currentPlaylistId || ids.length === 0) return
    await window.electronAPI.playlist.addItems(currentPlaylistId, ids)
    void queryClient.invalidateQueries({ queryKey: ['playlists'] })
    showToast(t('playlist.addedToCurrent'))
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      // Ctrl and + is the zoom
      if (e.key === '+' && !e.ctrlKey && !e.altKey && !e.metaKey && selectedIds.size > 0 && !isEditingText() && !isDialogOpen()) {
        void addToCurrentPlaylist([...selectedIds])
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => { window.removeEventListener('keydown', onKeyDown) }
  })

  return { currentPlaylistId, currentPlaylistItemIds }
}
