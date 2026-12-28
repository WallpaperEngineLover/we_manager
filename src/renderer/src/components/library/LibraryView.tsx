import { useState, useCallback, useMemo } from 'react'
import DetailSidebar from '../common/DetailSidebar'
import { usePreviewSize } from '../../hooks/usePreviewSize'
import { usePersistentState } from '../../hooks/usePersistentState'
import { useCardBadges, useCardBorders, useCardSteamState } from '../../hooks/useCardBorders'
import { useConfig, useLweInstalled } from '../../hooks/queries'
import { useApplyWallpaper, useSubscribe, useUnsubscribe } from '../../hooks/useWallpaperActions'
import { useDoubleClick } from '../../hooks/useDoubleClick'
import { useScrollTopOnChange } from '../../hooks/useScrollTopOnChange'
import { useSelectableGrid } from '../../hooks/useSelectableGrid'
import { detailSidebarProps, isPlayable } from '../../utils/wallpaper'
import FolderPanel from './FolderPanel'
import LibraryFilterPanel from './LibraryFilterPanel'
import LibraryGrid from './LibraryGrid'
import LibraryMenus, { type WallpaperMenuState } from './LibraryMenus'
import LibrarySelectionBar from './LibrarySelectionBar'
import LibraryToolbar from './LibraryToolbar'
import { useCurrentPlaylist } from './useCurrentPlaylist'
import { useFolderTree } from './useFolderTree'
import { useLibraryFilters } from './libraryFilters'
import { useLibraryItems } from './useLibraryItems'
import { useLibraryJobs } from './useLibraryJobs'
import { useLibraryPaging } from './useLibraryPaging'

interface LibraryViewProps {
  onBrowseCreator?: (creatorSteamId: string) => void
}

export default function LibraryView({ onBrowseCreator }: LibraryViewProps) {
  const controls = useLibraryFilters()
  const [showFilters, setShowFilters] = usePersistentState('we-library-show-filters', true, (v) => v !== false)
  const [showFolders, setShowFolders] = usePersistentState('we-library-show-folders', true, (v) => v !== false)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [previewSize, setPreviewSize] = usePreviewSize()
  const [ctxMenu, setCtxMenu] = useState<WallpaperMenuState | null>(null)

  const tree = useFolderTree()
  const { activeFolder, moveToFolder } = tree
  const steamStateOf = useCardSteamState()
  const cardBorders = useCardBorders()
  const cardBadges = useCardBadges()
  const lweInstalled = useLweInstalled()
  const isBackupConfigured = useConfig()?.backupPath != null
  const applyWallpaper = useApplyWallpaper()
  const subscribe = useSubscribe()
  const unsubscribe = useUnsubscribe()

  const items = useLibraryItems({
    filters: controls.filters,
    filterState: controls.filterState,
    sortBy: controls.sortBy,
    folders: tree.folders,
    activeFolder: tree.activeFolder
  })
  const paging = useLibraryPaging(items.allWallpapersForView, [
    controls.filterState,
    tree.activeFolder,
    controls.search,
    controls.sort
  ])
  const { wallpapers, page } = paging

  const wallpaperIds = useMemo(() => wallpapers.map((w) => w.id), [wallpapers])
  const { noteClick, onClickCapture } = useDoubleClick((id) => {
    const wallpaper = wallpapers.find((w) => w.id === id)
    if (lweInstalled && wallpaper && isPlayable(wallpaper)) void applyWallpaper(id)
  })
  const openDetail = useCallback((id: string, e: React.MouseEvent) => {
    setDetailId(id)
    noteClick(id, e)
  }, [noteClick])
  const shownIds = useMemo(() => new Set(items.allWallpapersForView.map((w) => w.id)), [items.allWallpapersForView])
  const selection = useSelectableGrid({
    ids: wallpaperIds,
    shownIds,
    dataAttr: 'data-wallpaper-id',
    onOpenDetail: openDetail
  })
  const { selectedIds, clearSelection, selectForContextMenu, containerProps } = selection

  useScrollTopOnChange(containerProps.ref, page)

  const { currentPlaylistId, currentPlaylistItemIds } = useCurrentPlaylist(selectedIds)
  const jobs = useLibraryJobs({ wallpapers: items.allWallpapersForView, selectedIds, unavailableNotBackedUp: items.unavailableNotBackedUp })

  function handleDrop(folderId: string, wallpaperId: string) {
    if (!wallpaperId) return
    void moveToFolder(folderId, selectedIds.has(wallpaperId) ? [...selectedIds] : [wallpaperId])
  }

  const [selectionFolder, setSelectionFolder] = useState(activeFolder)
  if (selectionFolder !== activeFolder) {
    setSelectionFolder(activeFolder)
    clearSelection()
  }

  function openWallpaperCtxMenu(e: React.MouseEvent, wallpaperId: string) {
    e.preventDefault()
    setCtxMenu({ x: e.clientX, y: e.clientY, ids: selectForContextMenu(wallpaperId) })
  }

  const chosenFrom = (ids: ReadonlySet<string>) => items.allWallpapersForView.filter((w) => ids.has(w.id))
  const shownMenu = ctxMenu && { ...ctxMenu, ids: ctxMenu.ids.filter((id) => shownIds.has(id)) }
  const ctxWallpapers = ctxMenu ? chosenFrom(new Set(ctxMenu.ids)) : []
  // playing it can move it to another page
  const detailWallpaper = detailId ? items.allWallpapersForView.find((w) => w.id === detailId) : undefined

  return (
    <div className="flex h-full flex-col">
      <LibraryToolbar
        controls={controls}
        jobs={jobs}
        showFilters={showFilters}
        setShowFilters={setShowFilters}
        showFolders={showFolders}
        setShowFolders={setShowFolders}
        pageSize={paging.pageSize}
        setPageSize={paging.setPageSize}
        previewSize={previewSize}
        setPreviewSize={setPreviewSize}
        isBackupConfigured={isBackupConfigured}
      />

      <LibrarySelectionBar
        jobs={jobs}
        shownCount={wallpapers.length}
        selected={chosenFrom(selectedIds)}
        selectedIds={selectedIds}
        unavailableNotBackedUp={items.unavailableNotBackedUp}
        unavailableCount={items.unavailableTotal}
        isBackupConfigured={isBackupConfigured}
      />

      <div className="flex flex-1 overflow-hidden" onClickCapture={onClickCapture}>
        {showFilters && <LibraryFilterPanel controls={controls} items={items} />}

        {showFolders && (
          <FolderPanel
            tree={tree}
            folderCounts={items.folderCounts}
            unsortedCount={items.unsorted.length}
            onDrop={handleDrop}
          />
        )}

        <LibraryGrid
          tree={tree}
          selection={selection}
          wallpapers={wallpapers}
          isLoading={items.isLoading}
          isLibraryEmpty={items.isLibraryEmpty}
          narrowed={controls.activeCount > 0 || controls.search !== ''}
          showFolders={showFolders}
          folderCounts={items.folderCounts}
          previewSize={previewSize}
          detailId={detailId}
          lweInstalled={lweInstalled}
          steamStateOf={steamStateOf}
          cardBorders={cardBorders}
          cardBadges={cardBadges}
          currentPlaylistId={currentPlaylistId}
          currentPlaylistItemIds={currentPlaylistItemIds}
          backupProgress={jobs.backupProgress}
          page={paging}
          onDrop={handleDrop}
          onWallpaperMenu={openWallpaperCtxMenu}
        />

        {detailId && detailWallpaper && (
          <DetailSidebar
            id={detailId}
            {...detailSidebarProps(detailWallpaper)}
            onClose={() => { setDetailId(null) }}
            onSubscribe={() => void subscribe(detailId)}
            onUnsubscribe={() => unsubscribe([detailId])}
            onPlay={(screen) => applyWallpaper(detailId, screen)}
            onBrowseCreator={onBrowseCreator}
          />
        )}
      </div>

      <LibraryMenus
        tree={tree}
        ctxMenu={shownMenu}
        onCloseCtxMenu={() => { setCtxMenu(null) }}
        ctxWallpapers={ctxWallpapers}
        onBrowseCreator={onBrowseCreator}
      />
    </div>
  )
}
