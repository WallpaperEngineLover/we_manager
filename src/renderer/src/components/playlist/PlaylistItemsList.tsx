import { Plus } from 'lucide-react'
import type { PlaylistMode, WallpaperMeta } from '@shared/types'
import PlaylistItemRow from './PlaylistItemRow'
import type { usePlaybackStates, usePlaylists } from '../../hooks/queries'
import { t } from '../../i18n'

interface Props {
  playlist: ReturnType<typeof usePlaylists>[number]
  mode: PlaylistMode
  wallpaperById: Map<string, WallpaperMeta>
  isPlaying: boolean
  currentItemIds: Set<ReturnType<typeof usePlaybackStates>[number]['currentItemId']>
  onOpenPicker: () => void
  onDragStart: (index: number) => void
  onDragOver: (index: number) => void
  onDrop: () => Promise<void>
  onPlayItem: (wallpaperId: string) => Promise<void>
  onRemoveItem: (wallpaperId: string) => Promise<void>
  onUpdateItem: (wallpaperId: string, patch: { volume?: number; durationSec?: number; endMinute?: number }) => Promise<void>
  onItemMenu: (e: React.MouseEvent, wallpaperId: string) => void
  onOpenDetail: (wallpaperId: string) => void
}

export default function PlaylistItemsList({
  playlist: activePlaylist,
  mode,
  wallpaperById,
  isPlaying,
  currentItemIds,
  onOpenPicker,
  onDragStart: handleDragStart,
  onDragOver: handleDragOver,
  onDrop: handleDrop,
  onPlayItem: handlePlayItem,
  onRemoveItem: handleRemoveItem,
  onUpdateItem: handleUpdateItem,
  onItemMenu: openItemCtxMenu,
  onOpenDetail
}: Props) {
  return (
    <>
      <div className="flex items-center justify-between px-4 pt-3">
        <span className="text-xs text-gray-600">
          {t('playlist.count', { count: activePlaylist.items.length })}
        </span>
        <button
          onClick={() => { onOpenPicker() }}
          className="flex items-center gap-2 rounded-lg bg-fg/5 px-3 py-1.5 text-xs text-gray-300 hover:bg-fg/10"
        >
          <Plus size={12} />
          {t('playlist.addWallpapers')}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-2">
        {activePlaylist.items.length === 0 && (
          <div className="flex h-32 items-center justify-center text-sm text-gray-600">
            {t('playlist.empty')}
          </div>
        )}
        {activePlaylist.items.map((item, index, items) => (
          <PlaylistItemRow
            key={item.wallpaperId}
            item={item}
            earlierEnd={items.slice(0, index).reduce((end, other) => Math.max(end, other.endMinute ?? 0), 0)}
            isLast={index === items.length - 1}
            wallpaper={wallpaperById.get(item.wallpaperId)}
            index={index}
            isPlaying={isPlaying}
            isCurrent={currentItemIds.has(item.wallpaperId)}
            onDragStart={handleDragStart}
            onDragOver={handleDragOver}
            onDrop={() => void handleDrop()}
            onPlay={() => void handlePlayItem(item.wallpaperId)}
            onRemove={() => void handleRemoveItem(item.wallpaperId)}
            onUpdate={(patch) => void handleUpdateItem(item.wallpaperId, patch)}
            onContextMenu={(e) => { openItemCtxMenu(e, item.wallpaperId) }}
            onOpenDetail={() => { onOpenDetail(item.wallpaperId) }}
            defaultDurationSec={activePlaylist.settings.defaultDurationSec}
            mode={mode}
            defaultVolume={activePlaylist.settings.defaultVolume}
          />
        ))}
      </div>
    </>
  )
}
