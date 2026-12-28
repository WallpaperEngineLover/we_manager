import type { WallpaperMeta } from '@shared/types'
import { ContextMenu, FolderMenuItems, MenuSelectionCount, MenuSeparator, VoteMenuItems, FavoriteMenuItems } from './ContextMenu'
import { useFolders } from '../../hooks/queries'
import { useWorkshopLock } from '../../hooks/useWorkshopLock'
import { useBatchVote } from '../../hooks/useVotes'
import { useBatchFavorite, useFavoriteIds } from '../../hooks/useFavorites'
import { isWorkshopId } from '../../utils/steam'
import { menuTargets } from './wallpaperMenuTargets'
import { ManageItems, PlaylistMenuItems, ReachItems, TransferItems } from './WallpaperContextMenuParts'

export default function WallpaperContextMenu({
  x,
  y,
  ids,
  wallpapers,
  onClose,
  onBrowseCreator
}: {
  x: number
  y: number
  ids: string[]
  wallpapers: WallpaperMeta[]
  onClose: () => void
  onBrowseCreator?: (creatorSteamId: string) => void
}) {
  const { moveToFolder, removeFromFolders, menuState } = useFolders()
  const batchVote = useBatchVote()
  const batchFavorite = useBatchFavorite()
  const favoriteIds = useFavoriteIds()
  const workshopLock = useWorkshopLock()
  const targets = menuTargets(wallpapers, !!workshopLock?.locked)
  const workshopIds = ids.filter(isWorkshopId)
  const { hasFolder, moveTargets } = menuState(ids)

  function run(action: () => unknown) {
    return () => {
      onClose()
      void action()
    }
  }

  return (
    <ContextMenu x={x} y={y} onClose={onClose}>
      <MenuSelectionCount count={ids.length} />

      <ManageItems targets={targets} run={run} />

      {workshopIds.length > 0 && (
        <>
          <MenuSeparator />
          <VoteMenuItems onVote={(up) => { run(() => batchVote(workshopIds, up))() }} />
          <FavoriteMenuItems
            ids={workshopIds}
            favorites={favoriteIds}
            onFavorite={(favIds, add) => { run(() => batchFavorite(favIds, add))() }}
          />
        </>
      )}

      <MenuSeparator />
      <ReachItems ids={ids} wallpapers={wallpapers} targets={targets} run={run} onBrowseCreator={onBrowseCreator} />

      <TransferItems targets={targets} run={run} />

      <MenuSeparator />
      <PlaylistMenuItems ids={ids} run={run} />
      <FolderMenuItems
        moveTargets={moveTargets}
        hasFolder={hasFolder}
        onMove={(folderId) => { run(() => moveToFolder(folderId, ids))() }}
        onRemove={run(() => removeFromFolders(ids))}
      />
    </ContextMenu>
  )
}
