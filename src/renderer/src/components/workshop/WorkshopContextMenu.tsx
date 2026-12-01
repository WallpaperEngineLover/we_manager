import { ExternalLink, Eye, EyeOff, Hash, Play, User } from 'lucide-react'
import type { WorkshopItem } from '@shared/types'
import {
  ContextMenu,
  FolderMenuItems,
  MenuItem,
  MenuSelectionCount,
  MenuSeparator,
  VoteMenuItems,
  FavoriteMenuItems
} from '../common/ContextMenu'
import { useBatchVote } from '../../hooks/useVotes'
import { useBatchFavorite, useFavoriteIds } from '../../hooks/useFavorites'
import { useFolders } from '../../hooks/queries'
import { useToast } from '../common/Toast'
import { useApplyWallpaper } from '../../hooks/useWallpaperActions'
import { copyIdList } from '../../utils/clipboard'
import { openWorkshopPage } from '../../utils/steam'
import { t } from '../../i18n'

export interface DownloadSize {
  label: string
  title: string
}

export interface CtxMenu {
  x: number
  y: number
  ids: string[]
}

interface Props {
  menu: CtxMenu
  onClose: () => void
  itemById: Map<string, WorkshopItem>
  libraryIdSet: Set<string>
  playableSet: Set<string>
  ignoredCreatorSet: Set<string>
  downloadSize: (ids: string[]) => DownloadSize | null
  enqueueSubscribe: (ids: string[]) => void
  unsubscribeIds: (ids: string[]) => Promise<void>
  toggleIgnoreCreator: (creatorSteamId: string) => Promise<void>
  onBrowseCreator?: (creatorSteamId: string) => void
}

export default function WorkshopContextMenu({
  menu,
  onClose,
  itemById,
  libraryIdSet,
  playableSet,
  ignoredCreatorSet,
  downloadSize,
  enqueueSubscribe,
  unsubscribeIds,
  toggleIgnoreCreator,
  onBrowseCreator
}: Props) {
  const { showToast } = useToast()
  const batchVote = useBatchVote()
  const favoriteSet = useFavoriteIds()
  const batchFavorite = useBatchFavorite()
  const applyWallpaper = useApplyWallpaper()
  const { moveToFolder, removeFromFolders, menuState } = useFolders()

  function run(action: () => unknown) {
    return () => {
      onClose()
      void action()
    }
  }

  const single = menu.ids.length === 1 ? itemById.get(menu.ids[0]) : undefined
  const libraryIds = menu.ids.filter((id) => libraryIdSet.has(id))
  const { hasFolder, moveTargets } = menuState(menu.ids)
  const menuSize = downloadSize(menu.ids)

  return (
    <ContextMenu x={menu.x} y={menu.y} onClose={onClose} className="min-w-[180px]">
      <MenuSelectionCount count={menu.ids.length} />
      {single && playableSet.has(single.publishedFileId) && (
        <>
          <MenuItem icon={Play} onClick={run(() => applyWallpaper(single.publishedFileId))}>
            {t('play.wallpaper')}
          </MenuItem>
          <MenuSeparator />
        </>
      )}
      <MenuItem onClick={run(() => { enqueueSubscribe(menu.ids) })}>
        <span title={menuSize?.title}>
          {t('subscribe.subscribe')}{menuSize && <span className="ml-1.5 text-xs text-gray-500">{menuSize.label}</span>}
        </span>
      </MenuItem>
      <MenuItem onClick={run(() => unsubscribeIds(menu.ids))}>{t('subscribe.unsubscribe')}</MenuItem>
      <MenuSeparator />
      <VoteMenuItems onVote={(up) => { run(() => batchVote(menu.ids, up))() }} />
      <FavoriteMenuItems
        ids={menu.ids}
        favorites={favoriteSet}
        onFavorite={(ids, add) => { run(() => batchFavorite(ids, add))() }}
      />
      <MenuSeparator />
      <MenuItem icon={ExternalLink} onClick={run(() => { menu.ids.forEach(openWorkshopPage) })}>
        {t('menu.openWorkshop')}
      </MenuItem>
      <MenuItem icon={Hash} onClick={run(() => copyIdList(menu.ids, showToast))}>
        {t('menu.copyIds')}
      </MenuItem>
      {single && (
        <MenuItem icon={User} onClick={run(() => onBrowseCreator?.(single.creatorSteamId))}>
          {t('menu.browseCreator')}
        </MenuItem>
      )}
      {libraryIds.length > 0 && (
        <>
          <MenuSeparator />
          <FolderMenuItems
            moveTargets={moveTargets}
            hasFolder={hasFolder}
            onMove={(folderId) => { run(() => moveToFolder(folderId, libraryIds))() }}
            onRemove={run(() => removeFromFolders(menu.ids))}
          />
        </>
      )}
      {single && (
        <MenuItem
          icon={ignoredCreatorSet.has(single.creatorSteamId) ? Eye : EyeOff}
          onClick={run(() => toggleIgnoreCreator(single.creatorSteamId))}
        >
          {ignoredCreatorSet.has(single.creatorSteamId) ? t('creator.unignore') : t('creator.ignore')}
        </MenuItem>
      )}
    </ContextMenu>
  )
}
