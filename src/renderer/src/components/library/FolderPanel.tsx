import { Eraser, Folder, FolderOpen, FolderPlus, ChevronRight, Loader2, Upload } from 'lucide-react'
import clsx from 'clsx'
import { childFolders } from '@shared/folderTree'
import InlineNameInput from '../common/InlineNameInput'
import ResizableWidth from '../common/ResizableWidth'
import { Reorderable } from '../common/Reorderable'
import { t } from '../../i18n'
import type { FolderTree } from './useFolderTree'

function folderRowClass(active: boolean): string {
  return clsx(
    'flex items-center gap-2 px-3 py-1.5 text-xs',
    active ? 'bg-fg/5 text-fg' : 'text-gray-400 hover:bg-fg/5 hover:text-gray-200'
  )
}

export function dropWallpaperId(e: React.DragEvent): string {
  return e.dataTransfer.getData('text/wallpaper-id')
}

export function NewFolderInput({ tree, depth }: { tree: FolderTree; depth: number }) {
  const { newFolderName, setNewFolderName, handleCreateFolderSubmit, setCreatingIn } = tree

  return (
    <div className="flex items-center gap-1 px-3 py-1.5" style={{ paddingLeft: 12 + depth * 14 }}>
      <FolderPlus size={14} className="shrink-0 text-gray-500" />
      <InlineNameInput
        value={newFolderName}
        onChange={setNewFolderName}
        onCommit={() => void handleCreateFolderSubmit()}
        onCancel={() => { setNewFolderName(''); setCreatingIn(null) }}
        placeholder={t('library.folderName')}
        className="min-w-0 flex-1 bg-transparent text-xs text-gray-200 outline-none placeholder-gray-600"
      />
    </div>
  )
}

export function RenameFolderInput({ tree, id, className }: { tree: FolderTree; id: string; className: string }) {
  const { renameValue, setRenameValue, handleRename, setRenamingId } = tree

  return (
    <InlineNameInput
      value={renameValue}
      onChange={setRenameValue}
      onCommit={() => void handleRename(id)}
      onCancel={() => { setRenamingId(null) }}
      stopClick
      className={className}
    />
  )
}

interface Props {
  tree: FolderTree
  folderCounts: Map<string, number>
  unsortedCount: number
  onDrop: (folderId: string, wallpaperId: string) => void
}

export default function FolderPanel({ tree, folderCounts, unsortedCount, onDrop: handleDrop }: Props) {
  const {
    folders,
    folderOrder,
    activeFolder,
    openFolders,
    renamingId,
    creatingIn,
    importStatus,
    startCreatingFolder,
    toggleFolderOpen,
    selectFolder,
    importing,
    handleImportWEConfig,
    handleCleanupFolders,
    openFolderMenu,
    openBlankMenu
  } = tree

  function renderFolderRows(parentId: string | null, depth: number): React.ReactNode {
    return childFolders(folders, parentId).map((folder) => {
      const children = childFolders(folders, folder.id)
      const expanded = openFolders.includes(folder.id)
      return (
        <div key={folder.id}>
          <Reorderable
            group="we-library-folder-order"
            id={folder.id}
            onMove={folderOrder.move}
            disabled={renamingId === folder.id}
          >
          <button
            onClick={() => { selectFolder(folder.id) }}
            onContextMenu={(e) => { openFolderMenu(e, folder) }}
            onDragOver={(e) => { e.preventDefault() }}
            onDrop={(e) => { handleDrop(folder.id, dropWallpaperId(e)) }}
            className={clsx(folderRowClass(activeFolder === folder.id), 'w-full')}
            style={{ paddingLeft: 12 + depth * 14 }}
          >
            {children.length > 0 ? (
              <span
                role="presentation"
                onClick={(e) => { e.stopPropagation(); toggleFolderOpen(folder.id) }}
                className="-mx-1 shrink-0 rounded p-0.5 hover:bg-fg/10"
              >
                <ChevronRight size={12} className={clsx('transition-transform', expanded && 'rotate-90')} />
              </span>
            ) : (
              <span className="w-3 shrink-0" />
            )}
            {activeFolder === folder.id ? <FolderOpen size={14} className="shrink-0" /> : <Folder size={14} className="shrink-0" />}
            {renamingId === folder.id ? (
              <RenameFolderInput tree={tree} id={folder.id} className="min-w-0 flex-1 bg-transparent text-xs text-gray-200 outline-none" />
            ) : (
              <span className="flex-1 truncate text-left">{folder.title}</span>
            )}
            <span className="text-gray-600">{folderCounts.get(folder.id) ?? 0}</span>
          </button>
          </Reorderable>
          {creatingIn?.parentId === folder.id && <NewFolderInput tree={tree} depth={depth + 1} />}
          {expanded && renderFolderRows(folder.id, depth + 1)}
        </div>
      )
    })
  }

  return (
    <ResizableWidth storageKey="we-folder-panel-width" defaultWidth={192} min={140} max={360} edge="right">
    <div
      className="flex w-full flex-col border-r border-fg/5 overflow-y-auto"
      onContextMenu={(e) => { openBlankMenu(e, null) }}
    >
      <div className="flex items-center justify-between px-3 pt-3 pb-1">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-gray-600">
          {t('library.folders')}
        </span>
        <div className="flex gap-1">
          <button
            onClick={() => void handleImportWEConfig()}
            disabled={importing}
            title={t('library.importConfig')}
            className="rounded p-0.5 text-gray-600 hover:text-gray-300 disabled:opacity-50"
          >
            {importing ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
          </button>
          <button
            onClick={() => void handleCleanupFolders()}
            title={t('library.cleanup')}
            className="rounded p-0.5 text-gray-600 hover:text-gray-300"
          >
            <Eraser size={12} />
          </button>
          <button
            onClick={() => { startCreatingFolder(null) }}
            title={t('library.createFolder')}
            className="rounded p-0.5 text-gray-600 hover:text-gray-300"
          >
            <FolderPlus size={12} />
          </button>
        </div>
      </div>

      {importStatus && (
        <div className="px-3 py-1.5 text-[10px] text-gray-400 border-b border-fg/5">
          {importStatus}
        </div>
      )}

      <button onClick={() => { selectFolder(null) }} className={folderRowClass(activeFolder === null)}>
        <Folder size={14} />
        <span className="flex-1 text-left truncate">{t('library.defaultFolder')}</span>
        <span className="text-gray-600">{unsortedCount}</span>
      </button>

      {creatingIn?.parentId === null && <NewFolderInput tree={tree} depth={0} />}

      {renderFolderRows(null, 0)}
    </div>
    </ResizableWidth>
  )
}
