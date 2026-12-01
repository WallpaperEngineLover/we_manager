import { useEffect, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { WallpaperFolder } from '@shared/types'
import { childFolders, folderChain } from '@shared/folderTree'
import { useFolders } from '../../hooks/queries'
import { usePersistentState } from '../../hooks/usePersistentState'
import { useReorder } from '../common/Reorderable'
import { t } from '../../i18n'
import { toggle } from '../../utils/array'

function useFolderImport(refetchFolders: () => unknown) {
  const queryClient = useQueryClient()
  const [importStatus, setImportStatus] = useState<string | null>(null)

  async function handleImportWEConfig() {
    try {
      const filePath = await window.electronAPI.config.pickFile()
      if (!filePath) return
      const result = await window.electronAPI.config.importWE(filePath)
      void refetchFolders()
      void queryClient.invalidateQueries({ queryKey: ['library'] })
      setImportStatus(t('library.importedConfig', { folders: result.folders, playlists: result.playlists }))
    } catch (err) {
      setImportStatus(t('setup.importFailed', { error: (err as Error).message }))
    }
  }

  async function handleCleanupFolders() {
    const { removed } = await window.electronAPI.folders.cleanup()
    void refetchFolders()
    setImportStatus(removed > 0 ? t('library.cleanedUp', { count: removed }) : t('library.nothingToClean'))
  }

  return { importStatus, handleImportWEConfig, handleCleanupFolders }
}


function withChainOpen(open: string[], folders: WallpaperFolder[], id: string): string[] {
  const missing = folderChain(folders, id).filter((x) => !open.includes(x))
  return missing.length > 0 ? [...open, ...missing] : open
}

function activeFolderInfo(folders: WallpaperFolder[], activeFolder: string | null) {
  const active = activeFolder ? folders.find((f) => f.id === activeFolder) : undefined
  const parent = active?.parentId ?? null
  return { title: active?.title, parent, parentTitle: parent ? folders.find((f) => f.id === parent)?.title : undefined }
}

export function useFolderTree() {
  const [activeFolder, setActiveFolder] = usePersistentState<string | null>('we-library-folder', null, (v) =>
    typeof v === 'string' ? v : null
  )
  const [folderMenu, setFolderMenu] = useState<{ folder: WallpaperFolder; x: number; y: number } | null>(null)
  const [blankMenu, setBlankMenu] = useState<{ x: number; y: number; parentId: string | null } | null>(null)
  const [openFolders, setOpenFolders] = usePersistentState<string[]>('we-library-folders-open', [], (v) =>
    Array.isArray(v) ? v.filter((id): id is string => typeof id === 'string') : []
  )
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')

  const { folders: savedFolders, foldersLoaded, refetchFolders, moveToFolder } = useFolders()
  const savedIds = useMemo(() => savedFolders.map((f) => f.id), [savedFolders])
  const folderOrder = useReorder('we-library-folder-order', savedIds)
  const folders = useMemo(
    () => folderOrder.sortItems(savedFolders, (f) => f.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [savedFolders, folderOrder.order]
  )

  useEffect(() => {
    if (foldersLoaded && activeFolder && !folders.some((f) => f.id === activeFolder)) setActiveFolder(null)
  }, [foldersLoaded, folders, activeFolder, setActiveFolder])

  const [creatingIn, setCreatingIn] = useState<{ parentId: string | null } | null>(null)
  const [newFolderName, setNewFolderName] = useState('')
  const { importStatus, handleImportWEConfig, handleCleanupFolders } = useFolderImport(refetchFolders)

  function startCreatingFolder(parentId: string | null) {
    setNewFolderName('')
    setCreatingIn({ parentId })
    if (parentId) revealFolder(parentId)
  }

  async function handleCreateFolderSubmit() {
    const target = creatingIn
    const title = newFolderName.trim()
    setNewFolderName('')
    setCreatingIn(null)
    if (!target || !title) return
    await window.electronAPI.folders.create(title, target.parentId ?? undefined)
    void refetchFolders()
  }

  function toggleFolderOpen(id: string) {
    setOpenFolders((prev) => toggle(prev, id))
  }

  function revealFolder(id: string) {
    setOpenFolders((prev) => withChainOpen(prev, folders, id))
  }

  function selectFolder(id: string | null) {
    if (id) revealFolder(id)
    setActiveFolder(id)
  }

  async function handleRename(id: string) {
    if (!renameValue.trim()) return
    await window.electronAPI.folders.rename(id, renameValue.trim())
    setRenamingId(null)
    void refetchFolders()
  }

  async function handleDeleteFolder(id: string) {
    const parentId = folders.find((f) => f.id === id)?.parentId ?? null
    await window.electronAPI.folders.delete(id)
    if (activeFolder === id) setActiveFolder(parentId)
    setFolderMenu(null)
    void refetchFolders()
  }

  function openFolderMenu(e: React.MouseEvent, folder: WallpaperFolder) {
    e.preventDefault()
    setFolderMenu({ folder, x: e.clientX, y: e.clientY })
  }

  function openBlankMenu(e: React.MouseEvent, parentId: string | null) {
    if (e.defaultPrevented) return
    e.preventDefault()
    setBlankMenu({ x: e.clientX, y: e.clientY, parentId })
  }

  const { title: activeFolderTitle, parent: activeParent, parentTitle: activeParentTitle } = useMemo(
    () => activeFolderInfo(folders, activeFolder),
    [folders, activeFolder]
  )
  const gridFolders = useMemo(() => childFolders(folders, activeFolder), [folders, activeFolder])

  return {
    folders,
    folderOrder,
    moveToFolder,
    activeFolder,
    folderMenu,
    setFolderMenu,
    blankMenu,
    setBlankMenu,
    openFolders,
    renamingId,
    setRenamingId,
    renameValue,
    setRenameValue,
    creatingIn,
    setCreatingIn,
    newFolderName,
    setNewFolderName,
    importStatus,
    startCreatingFolder,
    handleCreateFolderSubmit,
    toggleFolderOpen,
    selectFolder,
    handleImportWEConfig,
    handleCleanupFolders,
    handleRename,
    handleDeleteFolder,
    openFolderMenu,
    openBlankMenu,
    activeFolderTitle,
    activeParent,
    activeParentTitle,
    gridFolders
  }
}

export type FolderTree = ReturnType<typeof useFolderTree>
