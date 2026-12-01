import { openStore } from '../utils/safeStore'
import type { WallpaperMeta, WallpaperFolder } from '@shared/types'

export interface LibraryStore {
  wallpapers: Record<string, WallpaperMeta>
  tags: string[]
  folders: WallpaperFolder[]
  resolutionsVersion: number
}

const fileStore = openStore<LibraryStore>({
  name: 'library',
  defaults: {
    wallpapers: {},
    tags: [],
    folders: [],
    resolutionsVersion: 0
  }
})

// electron-store re-reads and parses the whole file on every get, and the wallpaper map is megabytes
let wallpapersCache: LibraryStore['wallpapers'] | null = null

export const store = {
  get path(): string {
    return fileStore.path
  },
  get<K extends keyof LibraryStore>(key: K): LibraryStore[K] {
    if (key !== 'wallpapers') return fileStore.get(key)
    wallpapersCache ??= fileStore.get('wallpapers')
    return wallpapersCache as LibraryStore[K]
  },
  set<K extends keyof LibraryStore>(key: K, value: LibraryStore[K]): void {
    if (key === 'wallpapers') wallpapersCache = null
    fileStore.set(key as string, value)
    if (key === 'wallpapers') wallpapersCache = value as LibraryStore['wallpapers']
  }
}

export function sameTags(a: string[] | undefined, b: string[] | undefined): boolean {
  if (!a || !b) return a === b
  return a.length === b.length && a.every((t) => b.includes(t))
}

export function getWallpaper(id: string): WallpaperMeta | null {
  const wallpapers = store.get('wallpapers')
  return wallpapers[id] ?? null
}
