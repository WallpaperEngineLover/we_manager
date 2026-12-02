import * as fs from 'fs'
import { randomUUID } from 'crypto'
import type { WallpaperFolder } from '@shared/types'
import { findAndMutate } from '../utils/collections'
import { parseProjectText } from '../utils/projectJson'
import { store } from './library-store'
import { libraryMatcher, noteUnmatched } from './library-match'
import { readWeFolders, type IncomingFolder } from '@shared/weConfig'

export function getAllFolders(): WallpaperFolder[] {
  return store.get('folders')
}

export function createFolder(title: string, parentId?: string): WallpaperFolder {
  const folders = store.get('folders')
  const folder: WallpaperFolder = { id: randomUUID(), title, items: [] }
  if (parentId && folders.some((f) => f.id === parentId)) folder.parentId = parentId
  folders.push(folder)
  store.set('folders', folders)
  return folder
}

function updateFolder(id: string, mutate: (folder: WallpaperFolder) => void): WallpaperFolder | null {
  const folders = store.get('folders')
  const folder = findAndMutate(folders, id, mutate)
  if (folder) store.set('folders', folders)
  return folder
}

export function renameFolder(id: string, title: string): WallpaperFolder | null {
  return updateFolder(id, (folder) => {
    folder.title = title
  })
}

function withoutFolder(all: WallpaperFolder[], id: string): WallpaperFolder[] {
  const parentId = all.find((f) => f.id === id)?.parentId
  const folders = all.filter((f) => f.id !== id)
  for (const folder of folders) {
    if (folder.parentId !== id) continue
    if (parentId) folder.parentId = parentId
    else delete folder.parentId
  }
  return folders
}

export function deleteFolders(ids: string[]): void {
  store.set('folders', ids.reduce(withoutFolder, store.get('folders')))
}

export function deleteFolder(id: string): void {
  deleteFolders([id])
}

export function addItemsToFolder(folderId: string, itemIds: string[]): WallpaperFolder | null {
  const folders = store.get('folders')
  const moving = new Set(itemIds)
  for (const folder of folders) {
    if (folder.id === folderId) continue
    folder.items = folder.items.filter((id) => !moving.has(id))
  }

  const target = findAndMutate(folders, folderId, (folder) => {
    const set = new Set(folder.items)
    for (const id of itemIds) set.add(id)
    folder.items = [...set]
  })

  if (target) store.set('folders', folders)
  return target
}

export function removeItemsFromFolder(folderId: string, itemIds: string[]): WallpaperFolder | null {
  return updateFolder(folderId, (folder) => {
    const remove = new Set(itemIds)
    folder.items = folder.items.filter((id) => !remove.has(id))
  })
}

export function cleanupFolders(): number {
  const wallpapers = store.get('wallpapers')
  const validIds = new Set(Object.keys(wallpapers))
  const folders = store.get('folders')
  const seen = new Set<string>()
  let removed = 0

  for (const folder of folders) {
    const before = folder.items.length
    folder.items = folder.items.filter((id) => {
      if (!validIds.has(id) || seen.has(id)) return false
      seen.add(id)
      return true
    })
    removed += before - folder.items.length
  }

  if (removed > 0) {
    store.set('folders', folders)
    console.log(`[Library] Folder cleanup: removed ${removed} stale item(s)`)
  }

  return removed
}

export interface FolderImport {
  folders: number
  missingIds: string[]
  unmatched: number
}

export function importWEConfig(configPath: string, replaceable: ReadonlySet<string> = new Set()): FolderImport {
  const incoming = readWeFolders(parseProjectText(fs.readFileSync(configPath, 'utf8')))
  const folders = store.get('folders')
  const match = libraryMatcher(Object.values(store.get('wallpapers')))
  const filed = new Set(folders.filter((f) => !replaceable.has(f.id)).flatMap((f) => f.items))
  const result: FolderImport = { folders: 0, missingIds: [], unmatched: 0 }

  const folderFor = (title: string, parentId: string | undefined): WallpaperFolder => {
    const existing = folders.find((f) => !replaceable.has(f.id) && f.title === title && f.parentId === parentId)
    if (existing) return existing
    const folder: WallpaperFolder = { id: randomUUID(), title, items: [] }
    if (parentId) folder.parentId = parentId
    folders.push(folder)
    return folder
  }

  const file = (target: WallpaperFolder, id: string): void => {
    if (filed.has(id)) return
    filed.add(id)
    for (const folder of folders) {
      if (replaceable.has(folder.id)) folder.items = folder.items.filter((other) => other !== id)
    }
    target.items.push(id)
  }

  const merge = (sources: IncomingFolder[], parentId?: string): void => {
    for (const source of sources) {
      result.folders++
      const target = folderFor(source.title, parentId)
      for (const item of source.items) {
        const known = match(item)
        if (known) file(target, known)
        else noteUnmatched(item, result)
      }
      merge(source.subfolders, target.id)
    }
  }

  merge(incoming)
  if (result.folders > 0) store.set('folders', folders)

  console.log(`[Library] WE config imported: ${result.folders} folders`)
  return result
}
