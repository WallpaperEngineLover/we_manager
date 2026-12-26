import { useMemo, useState } from 'react'
import clsx from 'clsx'
import { Plus } from 'lucide-react'
import { activeDayNight } from '@shared/dayNight'
import type { PlaylistMode, WallpaperMeta, PlaylistItemPatch } from '@shared/types'
import PlaylistItemRow from './PlaylistItemRow'
import { FiltersToggle, ResetFiltersButton, SearchInput } from '../common/GridControls'
import LibraryFilterPanel from '../library/LibraryFilterPanel'
import { useWallpaperFilters } from '../library/useWallpaperFilters'
import { usePersistentState } from '../../hooks/usePersistentState'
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
  onDragEnd: () => void
  onDragOver: (index: number) => void
  onDrop: () => Promise<void>
  onPlayItem: (wallpaperId: string) => Promise<void>
  onRemoveItem: (wallpaperId: string) => Promise<void>
  onUpdateItem: (wallpaperId: string, patch: PlaylistItemPatch) => Promise<void>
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
  onDragEnd: handleDragEnd,
  onDragOver: handleDragOver,
  onDrop: handleDrop,
  onPlayItem: handlePlayItem,
  onRemoveItem: handleRemoveItem,
  onUpdateItem: handleUpdateItem,
  onItemMenu: openItemCtxMenu,
  onOpenDetail
}: Props) {
  const [search, setSearch] = useState('')
  const [showFilters, setShowFilters] = usePersistentState('we-playlist-show-filters', false, (v) => v === true)
  const members = useMemo(
    () => activePlaylist.items.map((i) => wallpaperById.get(i.wallpaperId)).filter((w) => w !== undefined),
    [activePlaylist.items, wallpaperById]
  )
  const { controls, items: filterItems } = useWallpaperFilters(members, showFilters)
  const kept = useMemo(() => new Set(filterItems.filtered.map((w) => w.id)), [filterItems.filtered])
  const needle = search.trim().toLowerCase()
  const rows = []
  let latestEnd = 0
  for (const [index, item] of activePlaylist.items.entries()) {
    const wallpaper = wallpaperById.get(item.wallpaperId)
    const found = !needle || (wallpaper?.title ?? item.wallpaperId).toLowerCase().includes(needle)
    if (found && (controls.activeCount === 0 || kept.has(item.wallpaperId))) rows.push({ item, index, wallpaper, earlierEnd: latestEnd })
    latestEnd = Math.max(latestEnd, item.endMinute ?? 0)
  }

  return (
    <>
      <div className="flex items-center justify-between gap-3 px-4 pt-3">
        <FiltersToggle open={showFilters} activeCount={controls.activeCount} onClick={() => { setShowFilters((v) => !v) }} />
        <span className="text-xs text-gray-600">
          {t('playlist.count', { count: activePlaylist.items.length })}
        </span>
        <SearchInput value={search} placeholder={t('playlist.search')} onChange={setSearch} />
        {controls.activeCount > 0 && <ResetFiltersButton onClick={controls.resetFilters} />}
        <button
          onClick={() => { onOpenPicker() }}
          className="flex items-center gap-2 rounded-lg bg-fg/5 px-3 py-1.5 text-xs text-gray-300 hover:bg-fg/10"
        >
          <Plus size={12} />
          {t('playlist.addWallpapers')}
        </button>
      </div>

      <div className={clsx('flex min-h-0 flex-1', showFilters && 'mt-3 border-t border-fg/5')}>
      {showFilters && <LibraryFilterPanel controls={controls} items={filterItems} />}
      <div className="flex-1 overflow-y-auto p-4 space-y-2">
        {activePlaylist.items.length === 0 && (
          <div className="flex h-32 items-center justify-center text-sm text-gray-600">
            {t('playlist.empty')}
          </div>
        )}
        {activePlaylist.items.length > 0 && rows.length === 0 && (
          <div className="flex h-32 items-center justify-center text-sm text-gray-600">
            {t('picker.empty')}
          </div>
        )}
        {rows.map(({ item, index, earlierEnd, wallpaper }) => (
          <PlaylistItemRow
            key={item.wallpaperId}
            item={item}
            earlierEnd={earlierEnd}
            isLast={index === activePlaylist.items.length - 1}
            wallpaper={wallpaper}
            index={index}
            isPlaying={isPlaying}
            isCurrent={currentItemIds.has(item.wallpaperId)}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
            onDragOver={handleDragOver}
            onDrop={() => void handleDrop()}
            onPlay={() => void handlePlayItem(item.wallpaperId)}
            onRemove={() => void handleRemoveItem(item.wallpaperId)}
            onUpdate={(patch) => void handleUpdateItem(item.wallpaperId, patch)}
            onContextMenu={(e) => { openItemCtxMenu(e, item.wallpaperId) }}
            onOpenDetail={() => { onOpenDetail(item.wallpaperId) }}
            defaultDurationSec={activePlaylist.settings.defaultDurationSec}
            mode={mode}
            dayNight={!!activeDayNight(activePlaylist.settings)}
            defaultVolume={activePlaylist.settings.defaultVolume}
          />
        ))}
      </div>
      </div>
    </>
  )
}
