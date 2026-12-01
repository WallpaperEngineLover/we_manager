import * as fs from 'fs'
import { randomUUID } from 'crypto'
import type { WallpaperFolder } from '@shared/types'
import { findAndMutate } from '../utils/collections'
import { store } from './library-store'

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

export function deleteFolder(id: string): void {
  const all = store.get('folders')
  const parentId = all.find((f) => f.id === id)?.parentId
  const folders = all.filter((f) => f.id !== id)
  for (const folder of folders) {
    if (folder.parentId !== id) continue
    if (parentId) folder.parentId = parentId
    else delete folder.parentId
  }
  store.set('folders', folders)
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

type JsonRecord = Record<string, unknown>

const asRecord = (v: unknown): JsonRecord | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as JsonRecord) : null)
const asRecords = (v: unknown): JsonRecord[] => (Array.isArray(v) ? v.map(asRecord).filter((r) => r !== null) : [])

function bestProfile(data: unknown): { folders: JsonRecord[]; playlists: JsonRecord[] } {
  let best = { folders: [] as JsonRecord[], playlists: [] as JsonRecord[] }
  for (const profile of Object.values(asRecord(data) ?? {})) {
    const general = asRecord(asRecord(profile)?.general)
    if (!general) continue
    const folders = asRecords(asRecord(general.browser)?.folders)
    const playlists = asRecords(general.playlists)
    if (folders.length + playlists.length > best.folders.length + best.playlists.length) best = { folders, playlists }
  }
  return best
}

function playlistItemIds(items: unknown): string[] {
  const ids: string[] = []
  for (const filePath of Array.isArray(items) ? items : []) {
    const match = typeof filePath === 'string' ? /\/431960\/(\d+)\//.exec(filePath) : null
    if (match) ids.push(match[1])
  }
  return ids
}

export function importWEConfig(configPath: string): { folders: number; playlists: number } {
  const { folders: weFolders, playlists: wePlaylists } = bestProfile(JSON.parse(fs.readFileSync(configPath, 'utf8')) as unknown)
  const imported: WallpaperFolder[] = []
  const existingTitles = new Set(store.get('folders').map((f) => f.title))
  const add = (title: string, items: string[]): void => {
    imported.push({ id: randomUUID(), title, items })
    existingTitles.add(title)
  }

  for (const f of weFolders) {
    const title = typeof f.title === 'string' ? f.title : 'Untitled'
    if (existingTitles.has(title)) continue
    add(title, Object.keys(asRecord(f.items) ?? {}).filter((k) => /^\d+$/.test(k)))
  }
  for (const p of wePlaylists) {
    const title = typeof p.name === 'string' ? p.name : 'Untitled Playlist'
    if (existingTitles.has(title)) continue
    const items = playlistItemIds(p.items)
    if (items.length > 0) add(title, items)
  }

  if (imported.length > 0) {
    const folders = store.get('folders')
    folders.push(...imported)
    store.set('folders', folders)
  }

  console.log(`[Library] WE config imported: ${imported.length} folders/playlists from ${weFolders.length} folders + ${wePlaylists.length} playlists`)
  return { folders: weFolders.length, playlists: wePlaylists.length }
}
