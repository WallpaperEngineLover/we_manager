import { ChevronLeft, Folder, FolderOpen } from 'lucide-react'
import type { ComponentProps } from 'react'
import type { WallpaperMeta } from '@shared/types'
import { LoadingSpinner, MarqueeOverlay, Pagination } from '../common/GridControls'
import { previewGridStyle, type PreviewSize } from '../../hooks/usePreviewSize'
import type { LibraryJobs } from './useLibraryJobs'
import { t } from '../../i18n'
import WallpaperCard from './WallpaperCard'
import { NewFolderInput, RenameFolderInput, dropWallpaperId } from './FolderPanel'
import type { FolderTree } from './useFolderTree'
import type { useSelectableGrid } from '../../hooks/useSelectableGrid'
import { useStableCallback } from '../../hooks/useStableCallback'

type Selection = ReturnType<typeof useSelectableGrid>
type CardProps = ComponentProps<typeof WallpaperCard>

interface Props {
  tree: FolderTree
  selection: Selection
  wallpapers: WallpaperMeta[]
  isLoading: boolean
  isLibraryEmpty: boolean
  narrowed: boolean
  showFolders: boolean
  folderCounts: Map<string, number>
  previewSize: PreviewSize
  detailId: string | null
  lweInstalled: boolean
  steamStateOf: (id: string) => CardProps['steam']
  cardBorders: CardProps['borders']
  cardBadges: CardProps['badges']
  currentPlaylistId: string | null
  currentPlaylistItemIds: Set<string>
  backupProgress: LibraryJobs['backupProgress']
  page: { safePage: number; totalPages: number; totalItems: number; setPage: (page: number) => void }
  onDrop: (folderId: string, wallpaperId: string) => void
  onWallpaperMenu: (e: React.MouseEvent, wallpaperId: string) => void
}

export default function LibraryGrid({
  tree,
  selection,
  wallpapers,
  isLoading,
  isLibraryEmpty,
  narrowed,
  showFolders,
  folderCounts,
  previewSize,
  detailId,
  lweInstalled,
  steamStateOf,
  cardBorders,
  cardBadges,
  currentPlaylistId,
  currentPlaylistItemIds,
  backupProgress,
  page: { safePage, totalPages, totalItems, setPage },
  onDrop: handleDrop,
  onWallpaperMenu: openWallpaperCtxMenu
}: Props) {
  const { activeFolder, activeFolderTitle, activeParent, activeParentTitle, gridFolders, creatingIn, renamingId, selectFolder, openFolderMenu, openBlankMenu } = tree
  const { selectedIds, handleCardSelect, containerProps, marquee } = selection
  const selectCard = useStableCallback(handleCardSelect)
  const openCardMenu = useStableCallback((id: string, e: React.MouseEvent) => { openWallpaperCtxMenu(e, id) })

  return (
    <div
      {...containerProps}
      onContextMenu={(e) => { openBlankMenu(e, activeFolder) }}
      className="relative flex-1 overflow-y-auto p-4 select-none"
    >
      {!showFolders && activeFolderTitle && (
        <div className="mb-3 flex items-center gap-1.5 text-xs text-gray-400">
          <button
            onClick={() => { selectFolder(activeParent) }}
            className="flex items-center gap-1 rounded bg-fg/5 px-2 py-1 text-gray-300 hover:bg-fg/10"
          >
            <ChevronLeft size={12} /> {activeParentTitle ?? t('library.defaultFolder')}
          </button>
          <FolderOpen size={12} className="ml-1 text-accent-400" />
          <span className="truncate text-gray-200">{activeFolderTitle}</span>
        </div>
      )}
      {!showFolders && creatingIn && (
        <div className="mb-3 max-w-xs rounded bg-fg/5"><NewFolderInput tree={tree} depth={0} /></div>
      )}
      {isLoading && <LoadingSpinner />}
      {!isLoading && wallpapers.length === 0 && (isLibraryEmpty || narrowed || gridFolders.length === 0) && (
        <div className="flex h-40 flex-col items-center justify-center gap-2 text-gray-500">
          <p>
            {isLibraryEmpty
              ? t('library.empty')
              : narrowed
                ? t('library.noMatches')
                : t('library.folderEmpty')}
          </p>
          {isLibraryEmpty && (
            <p className="text-xs">
              {t('library.emptyHint')}
            </p>
          )}
        </div>
      )}
      {gridFolders.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-4 mb-4">
          {gridFolders.map((folder) => (
            <div
              key={folder.id}
              onClick={() => { selectFolder(folder.id) }}
              onContextMenu={(e) => { openFolderMenu(e, folder) }}
              onDragOver={(e) => {
                e.preventDefault()
                e.currentTarget.classList.add('ring-2', 'ring-accent-500')
              }}
              onDragLeave={(e) => {
                e.currentTarget.classList.remove('ring-2', 'ring-accent-500')
              }}
              onDrop={(e) => {
                e.currentTarget.classList.remove('ring-2', 'ring-accent-500')
                handleDrop(folder.id, dropWallpaperId(e))
              }}
              className="group flex cursor-pointer items-center gap-3 rounded-lg bg-card p-4 transition-all hover:ring-1 hover:ring-accent-500/50"
            >
              <Folder size={28} className="shrink-0 text-accent-400" />
              <div className="min-w-0 flex-1">
                {!showFolders && renamingId === folder.id ? (
                  <RenameFolderInput tree={tree} id={folder.id} className="w-full bg-transparent text-sm font-medium text-gray-200 outline-none" />
                ) : (
                  <p className="truncate text-sm font-medium text-gray-200">
                    {folder.title}
                  </p>
                )}
                <p className="text-xs text-gray-500">
                  {t('library.folderItems', { count: folderCounts.get(folder.id) ?? 0 })}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="grid gap-4" style={previewGridStyle(previewSize)}>
        {wallpapers.map((wallpaper) => (
          <WallpaperCard
            key={wallpaper.id}
            wallpaper={wallpaper}
            selected={selectedIds.has(wallpaper.id)}
            isDetailOpen={detailId === wallpaper.id}
            lweInstalled={lweInstalled}
            steam={steamStateOf(wallpaper.id)}
            borders={cardBorders}
            badges={cardBadges}
            currentPlaylistId={currentPlaylistId}
            previewSize={previewSize}
            isInCurrentPlaylist={currentPlaylistItemIds.has(wallpaper.id)}
            backupProgress={backupProgress.get(wallpaper.id) ?? null}
            onSelect={selectCard}
            onContextMenu={openCardMenu}
          />
        ))}
      </div>

      {totalPages > 1 && (
        <div className="mt-6 flex justify-center">
          <Pagination page={safePage} totalPages={totalPages} onPage={setPage}>
            {t('pagination.page', { page: safePage, total: totalPages })} {t('pagination.items', { count: totalItems })}
          </Pagination>
        </div>
      )}

      <MarqueeOverlay marquee={marquee} />
    </div>
  )
}
