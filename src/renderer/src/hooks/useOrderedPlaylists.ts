import { useMemo } from 'react'
import { useReorder } from '../components/common/Reorderable'
import { usePlaylists } from './queries'

export const PLAYLIST_ORDER = 'we-playlist-order'

export function useOrderedPlaylists() {
  const saved = usePlaylists()
  const order = useReorder(PLAYLIST_ORDER, saved.map((p) => p.id))
  const playlists = useMemo(
    () => order.sortItems(saved, (p) => p.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [saved, order.order]
  )
  return { playlists, order }
}
