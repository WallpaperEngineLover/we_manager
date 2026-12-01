import { FolderPlus, Pencil, Trash2 } from 'lucide-react'
import type { WallpaperMeta } from '@shared/types'
import WallpaperContextMenu from '../common/WallpaperContextMenu'
import { ContextMenu, MenuItem } from '../common/ContextMenu'
import { t } from '../../i18n'
import type { FolderTree } from './useFolderTree'

export interface WallpaperMenuState {
  x: number
  y: number
  ids: string[]
}

interface Props {
  tree: FolderTree
  ctxMenu: WallpaperMenuState | null
  onCloseCtxMenu: () => void
  ctxWallpapers: WallpaperMeta[]
  onBrowseCreator?: (creatorSteamId: string) => void
}

export default function LibraryMenus({ tree, ctxMenu, onCloseCtxMenu, ctxWallpapers, onBrowseCreator }: Props) {
  const {
    folderMenu,
    setFolderMenu,
    blankMenu,
    setBlankMenu,
    setRenamingId,
    setRenameValue,
    startCreatingFolder,
    handleDeleteFolder
  } = tree

  return (
    <>
      {folderMenu && (
        <ContextMenu
          x={folderMenu.x}
          y={folderMenu.y}
          onClose={() => { setFolderMenu(null) }}
          className="min-w-[140px]"
        >
          <MenuItem
            icon={Pencil}
            onClick={() => {
              setRenamingId(folderMenu.folder.id)
              setRenameValue(folderMenu.folder.title)
              setFolderMenu(null)
            }}
          >
            {t('common.rename')}
          </MenuItem>
          <MenuItem
            icon={FolderPlus}
            onClick={() => {
              startCreatingFolder(folderMenu.folder.id)
              setFolderMenu(null)
            }}
          >
            {t('library.createSubfolder')}
          </MenuItem>
          <MenuItem icon={Trash2} danger onClick={() => void handleDeleteFolder(folderMenu.folder.id)}>
            {t('common.delete')}
          </MenuItem>
        </ContextMenu>
      )}

      {blankMenu && (
        <ContextMenu
          x={blankMenu.x}
          y={blankMenu.y}
          onClose={() => { setBlankMenu(null) }}
          className="min-w-[140px]"
        >
          <MenuItem
            icon={FolderPlus}
            onClick={() => {
              startCreatingFolder(blankMenu.parentId)
              setBlankMenu(null)
            }}
          >
            {blankMenu.parentId ? t('library.createSubfolder') : t('library.createFolder')}
          </MenuItem>
        </ContextMenu>
      )}

      {ctxMenu && (
        <WallpaperContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          ids={ctxMenu.ids}
          wallpapers={ctxWallpapers}
          onClose={onCloseCtxMenu}
          onBrowseCreator={onBrowseCreator}
        />
      )}
    </>
  )
}
