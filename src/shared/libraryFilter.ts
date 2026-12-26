import type { LibraryFilters, WallpaperMeta } from './types'

export function matchingWallpapers(all: WallpaperMeta[], filters: LibraryFilters = {}): WallpaperMeta[] {
  const { type, contentRating, searchText } = filters
  const q = searchText?.toLowerCase()
  const id = searchText?.trim()
  return all.filter((w) => {
    if (type && w.type !== type) return false
    if (contentRating && w.contentRating !== contentRating) return false
    return !q || w.id === id || w.title.toLowerCase().includes(q) || !!w.description?.toLowerCase().includes(q)
  })
}
