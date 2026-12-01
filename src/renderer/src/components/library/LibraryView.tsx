import { useState, useEffect, useMemo, useRef } from 'react'
import DetailSidebar from '../common/DetailSidebar'
import { usePreviewSize } from '../../hooks/usePreviewSize'
import { usePersistentState } from '../../hooks/usePersistentState'
import { useCardBadges, useCardBorders, useCardSteamState } from '../../hooks/useCardBorders'
import { useConfig, useLweInstalled } from '../../hooks/queries'
import { useApplyWallpaper, useSubscribe, useUnsubscribe } from '../../hooks/useWallpaperActions'
import { useSelectableGrid } from '../../hooks/useSelectableGrid'
import { detailSidebarProps } from '../../utils/wallpaper'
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
  const isBackupConfigured = useConfig()?.isBackupConfigured ?? false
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
  const selection = useSelectableGrid({
    ids: wallpaperIds,
    dataAttr: 'data-wallpaper-id',
    onOpenDetail: setDetailId
  })
  const { selectedIds, clearSelection, selectForContextMenu, containerProps } = selection

  const firstPage = useRef(page)
  useEffect(() => {
    if (firstPage.current === page) return
    firstPage.current = page
    containerProps.ref.current?.scrollTo({ top: 0 })
  }, [page, containerProps.ref])

  const { currentPlaylistId, currentPlaylistItemIds } = useCurrentPlaylist(selectedIds)
  const jobs = useLibraryJobs({ wallpapers, selectedIds, unavailableNotBackedUp: items.unavailableNotBackedUp })

  // dragging a selected card moves the whole selection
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

  const ctxWallpapers = ctxMenu ? wallpapers.filter((w) => ctxMenu.ids.includes(w.id)) : []
  const detailWallpaper = detailId ? wallpapers.find((w) => w.id === detailId) : undefined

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
        wallpapers={wallpapers}
        selectedIds={selectedIds}
        unavailableNotBackedUp={items.unavailableNotBackedUp}
        unavailableCount={items.unavailableTotal}
        isBackupConfigured={isBackupConfigured}
      />

      <div className="flex flex-1 overflow-hidden">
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
          activeCount={controls.activeCount}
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
        ctxMenu={ctxMenu}
        onCloseCtxMenu={() => { setCtxMenu(null) }}
        ctxWallpapers={ctxWallpapers}
        onBrowseCreator={onBrowseCreator}
      />
    </div>
  )
}
