import { useMemo, useState } from 'react'
import { useOrderedPlaylists } from '../../hooks/useOrderedPlaylists'
import type { PlaylistMode, ScreenTarget } from '@shared/types'
import PlaylistItemsList from './PlaylistItemsList'
import PlaylistListPanel from './PlaylistListPanel'
import PlaylistSettingsBar from './PlaylistSettingsBar'
import PlaylistTransport from './PlaylistTransport'
import { usePlaylistEdits } from './usePlaylistEdits'
import { usePlaylistPlayback } from './usePlaylistPlayback'
import WallpaperPickerModal from './WallpaperPickerModal'
import DetailSidebar from '../common/DetailSidebar'
import WallpaperContextMenu from '../common/WallpaperContextMenu'
import { useAllWallpapers, usePlaybackStates } from '../../hooks/queries'
import { useFavoriteIds } from '../../hooks/useFavorites'
import { useHotkeys } from '../../hooks/useHotkeys'
import { useApplyWallpaper, useSubscribe, useUnsubscribe } from '../../hooks/useWallpaperActions'
import { detailSidebarProps } from '../../utils/wallpaper'
import { useDisplayTargets } from '../../hooks/useDisplayTargets'
import { t } from '../../i18n'

interface PlaylistsViewProps {
  onBrowseCreator?: (creatorSteamId: string) => void
}

export default function PlaylistsView({ onBrowseCreator }: PlaylistsViewProps) {
  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [detailId, setDetailId] = useState<string | null>(null)

  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; wallpaperId: string } | null>(null)

  const { playlists, order: playlistOrder } = useOrderedPlaylists()
  const wallpapers = useAllWallpapers()
  const wallpaperById = useMemo(() => new Map(wallpapers.map((w) => [w.id, w])), [wallpapers])
  const playbackStates = usePlaybackStates()
  const { targets, perScreen } = useDisplayTargets()
  const [pickedScreen, setPickedScreen] = useState<ScreenTarget>('*')
  const screen = targets.includes(pickedScreen) ? pickedScreen : '*'
  const applyWallpaper = useApplyWallpaper()
  const subscribe = useSubscribe()
  const unsubscribe = useUnsubscribe()

  const activePlaylist = playlists.find((p) => p.id === activePlaylistId) ?? null
  const mode: PlaylistMode = activePlaylist?.settings.mode ?? 'timer'
  const favoriteIds = useFavoriteIds()
  const favoriteCount = activePlaylist?.items.filter((i) => favoriteIds.has(i.wallpaperId)).length ?? 0

  const edits = usePlaylistEdits(activePlaylist)
  const playback = usePlaylistPlayback(activePlaylist, screen, playbackStates)
  const { isThisPlaylistActive, isPlaying, currentItemIds, thisStates, error } = playback

  useHotkeys({
    playSelected: () => { if (activePlaylist?.items.length) void playback.playOrResume() },
    addWallpapers: () => { if (activePlaylist) setPickerOpen(true) },
    shuffle: () => { if (activePlaylist && mode === 'timer') void edits.updateSettings({ randomize: !activePlaylist.settings.randomize }) }
  })

  async function handleAddWallpapers(wallpaperIds: string[]) {
    await edits.addItems(wallpaperIds)
    setPickerOpen(false)
  }

  function openItemCtxMenu(e: React.MouseEvent, wallpaperId: string) {
    e.preventDefault()
    setCtxMenu({ x: e.clientX, y: e.clientY, wallpaperId })
  }

  const ctxWallpaper = ctxMenu ? wallpaperById.get(ctxMenu.wallpaperId) : undefined
  const detailWallpaper = detailId ? wallpaperById.get(detailId) : undefined
  const existingIds = useMemo(
    () => new Set(activePlaylist?.items.map((i) => i.wallpaperId) ?? []),
    [activePlaylist]
  )

  return (
    <div className="flex h-full">
      <PlaylistListPanel
        playlists={playlists}
        playlistOrder={playlistOrder}
        playbackStates={playbackStates}
        activePlaylistId={activePlaylistId}
        setActivePlaylistId={setActivePlaylistId}
      />

      <div className="flex flex-1 overflow-hidden">
      <div className="flex flex-1 flex-col overflow-hidden">
        {!activePlaylist ? (
          <div className="flex h-full items-center justify-center text-gray-600">
            <p>{t('playlist.selectOrCreate')}</p>
          </div>
        ) : (
          <>
            <div className="border-b border-fg/5 px-4 py-3">
              <PlaylistTransport
                playlist={activePlaylist}
                perScreen={perScreen}
                targets={targets}
                screen={screen}
                setScreen={setPickedScreen}
                isThisPlaylistActive={isThisPlaylistActive}
                isPlaying={isPlaying}
                thisStates={thisStates}
                error={error}
                onPrevious={playback.previous}
                onPauseResume={playback.pauseResume}
                onNext={playback.next}
                onStop={playback.stop}
                onPlay={playback.play}
              />

              <PlaylistSettingsBar
                playlist={activePlaylist}
                mode={mode}
                favoriteCount={favoriteCount}
                updateSettings={edits.updateSettings}
              />
            </div>

            <PlaylistItemsList
              key={activePlaylist.id}
              playlist={activePlaylist}
              mode={mode}
              wallpaperById={wallpaperById}
              isPlaying={isPlaying}
              currentItemIds={currentItemIds}
              onOpenPicker={() => { setPickerOpen(true) }}
              onDragStart={edits.dragStart}
              onDragEnd={edits.dragEnd}
              onDragOver={edits.dragOver}
              onDrop={edits.drop}
              onPlayItem={playback.playItem}
              onRemoveItem={edits.removeItem}
              onUpdateItem={edits.updateItem}
              onItemMenu={openItemCtxMenu}
              onOpenDetail={(wallpaperId) => { setDetailId(wallpaperId) }}
            />
          </>
        )}
      </div>

      {detailWallpaper && (
        <DetailSidebar
          id={detailWallpaper.id}
          {...detailSidebarProps(detailWallpaper)}
          onClose={() => { setDetailId(null) }}
          onSubscribe={() => void subscribe(detailWallpaper.id)}
          onUnsubscribe={() => unsubscribe([detailWallpaper.id])}
          onPlay={(target) => applyWallpaper(detailWallpaper.id, target)}
          onBrowseCreator={onBrowseCreator}
        />
      )}
      </div>

      {pickerOpen && activePlaylist && (
        <WallpaperPickerModal
          excludeIds={existingIds}
          onAdd={(wallpaperIds) => void handleAddWallpapers(wallpaperIds)}
          onClose={() => { setPickerOpen(false) }}
        />
      )}

      {ctxMenu && (
        <WallpaperContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          ids={[ctxMenu.wallpaperId]}
          wallpapers={ctxWallpaper ? [ctxWallpaper] : []}
          onClose={() => { setCtxMenu(null) }}
          onBrowseCreator={onBrowseCreator}
        />
      )}
    </div>
  )
}
