import type { WorkshopItem } from '@shared/types'
import { hasTag } from '../../utils/tags'
import { matchesSearchTerms } from '../../utils/searchQuery'
import { OR_CATEGORIES, type WorkshopFilterState } from './workshopFilters'
import type { WorkshopFilterControls } from './useWorkshopFilters'

export interface ItemSets {
  playable: Set<string>
  library: Set<string>
  liked: Set<string>
  disliked: Set<string>
  favorite: Set<string>
}

interface Criteria {
  filters: WorkshopFilterState
  effective: WorkshopFilterControls['effective']
  searchQuery: WorkshopFilterControls['searchQuery']
  sets: ItemSets
  /** the plain words, for the lists Steam does not search: any of them is enough, as in its own search */
  anyTerms?: string[]
}

function inSizeRange(item: WorkshopItem, { sizeFilterMode, sizeFilterMb }: WorkshopFilterState): boolean {
  if (sizeFilterMode === 'none') return true
  if (item.fileSize == null) return false
  const limit = sizeFilterMb * 1024 * 1024
  return sizeFilterMode === 'lt' ? item.fileSize < limit : item.fileSize > limit
}

export function filterWorkshopItems(items: WorkshopItem[], { filters, effective, searchQuery, sets, anyTerms = [] }: Criteria): WorkshopItem[] {
  const searching = searchQuery.requiredTerms.length > 0 || searchQuery.excludeTerms.length > 0
  // the or-groups that actually narrow anything, worked out once instead of per item
  const orGroups = filters.filterMode === 'or' ? OR_CATEGORIES.map((key) => effective[key]).filter((tags) => tags.length > 1) : []
  const { notDownloaded, notInLibrary, notLiked, notDisliked, notFavorited } = filters
  const sizeLimited = filters.sizeFilterMode !== 'none'
  if (!orGroups.length && !notDownloaded && !notInLibrary && !notLiked && !notDisliked && !notFavorited && !sizeLimited && !searching && !anyTerms.length) {
    return items
  }
  return items.filter((item) => {
    const id = item.publishedFileId
    if (notDownloaded && sets.playable.has(id)) return false
    if (notInLibrary && sets.library.has(id)) return false
    if (notLiked && sets.liked.has(id)) return false
    if (notDisliked && sets.disliked.has(id)) return false
    if (notFavorited && sets.favorite.has(id)) return false
    if (sizeLimited && !inSizeRange(item, filters)) return false
    if (!orGroups.every((tags) => tags.some((tag) => hasTag(item.tags, tag)))) return false
    if (!searching && !anyTerms.length) return true
    const text = `${item.title} ${item.description} ${item.tags.join(' ')}`.toLowerCase()
    if (anyTerms.length && !anyTerms.some((term) => text.includes(term))) return false
    return matchesSearchTerms(text, searchQuery)
  })
}

// pages keep ignored items so they don't shift, "Show ignored" puts them at the end
export function pageOf(items: WorkshopItem[], page: number, pageSize: number, ignored: Set<string>, showIgnored: boolean) {
  const raw = items.slice((page - 1) * pageSize, page * pageSize)
  const shown = raw.filter((item) => !ignored.has(item.creatorSteamId))
  const hidden = raw.filter((item) => ignored.has(item.creatorSteamId))
  return { pageIgnoredItems: hidden, paginatedItems: showIgnored ? [...shown, ...hidden] : shown }
}
