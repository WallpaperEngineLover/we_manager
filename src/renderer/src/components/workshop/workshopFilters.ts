import type { WorkshopSource, WorkshopQueryType } from '@shared/types'
import {
  WE_SHOW_ONLY,
  WE_ASSET_GENRES,
  WE_SCRIPT_TYPES,
  migrateTagSelection,
  WE_TYPES,
  WE_ASSET_TYPES,
  WE_AGE_RATINGS,
  WE_GENRES,
  ALL_RESOLUTION_TAGS,
  migrateResolutionSelection
} from '../../constants/weFilters'

export const STORAGE_KEY = 'we-workshop-filters'
export const WORKSHOP_STALE_MS = 15 * 60_000
export const QUERY_TYPES: WorkshopQueryType[] = [
  'RankedByVote',
  'RankedByPublicationDate',
  'RankedByTrend',
  'RankedByTotalUniqueSubscriptions',
  'RankedByLastUpdatedDate'
]
export const SOURCES: WorkshopSource[] = ['all', 'subscribed', 'friendsFavorites', 'friendsCreated', 'followed']
const STORAGE_VERSION = 3

export const ALL_TAGS = {
  types: WE_TYPES.map((i) => i.tag),
  assetTypes: WE_ASSET_TYPES.map((i) => i.tag),
  assetGenres: WE_ASSET_GENRES.map((i) => i.tag),
  scriptTypes: WE_SCRIPT_TYPES.map((i) => i.tag),
  ageRatings: WE_AGE_RATINGS.map((i) => i.tag),
  resolutions: ALL_RESOLUTION_TAGS,
  genres: WE_GENRES.map((i) => i.tag)
}
export type TagCategory = keyof typeof ALL_TAGS
export const TAG_CATEGORIES = Object.keys(ALL_TAGS) as TagCategory[]
export const OR_CATEGORIES: TagCategory[] = ['types', 'ageRatings', 'resolutions', 'genres']

export interface WorkshopFilterState extends Record<TagCategory, string[]> {
  _v: typeof STORAGE_VERSION
  filterMode: 'and' | 'or'
  showOnly: string[]
  notDownloaded: boolean
  notInLibrary: boolean
  notLiked: boolean
  notDisliked: boolean
  notFavorited: boolean
  sizeFilterMode: 'none' | 'lt' | 'gt'
  sizeFilterMb: number
}

export const DEFAULT_STATE: WorkshopFilterState = {
  _v: STORAGE_VERSION,
  filterMode: 'or',
  showOnly: [],
  types: ['Scene', 'Video', 'Web'],
  assetTypes: [],
  assetGenres: [],
  scriptTypes: [],
  ageRatings: ALL_TAGS.ageRatings,
  resolutions: ALL_RESOLUTION_TAGS,
  genres: ALL_TAGS.genres,
  notDownloaded: false,
  notInLibrary: false,
  notLiked: false,
  notDisliked: false,
  notFavorited: false,
  sizeFilterMode: 'none',
  sizeFilterMb: 100
}

export function loadFilters(stored: unknown): WorkshopFilterState {
  const parsed = stored as Partial<WorkshopFilterState>
  if ((parsed['_v'] as number | undefined) === 2) {
    return {
      ...DEFAULT_STATE,
      ...parsed,
      _v: STORAGE_VERSION,
      showOnly: migrateTagSelection(parsed.showOnly, WE_SHOW_ONLY),
      assetTypes: migrateTagSelection(parsed.assetTypes, WE_ASSET_TYPES),
      resolutions: migrateResolutionSelection(parsed.resolutions)
    }
  }
  if (parsed['_v'] !== STORAGE_VERSION) return DEFAULT_STATE
  const state = { ...DEFAULT_STATE, ...parsed }
  if ('resolutions' in parsed) state.resolutions = migrateResolutionSelection(parsed.resolutions)
  return state
}

export function effectiveTags(filters: WorkshopFilterState): Record<TagCategory, string[]> {
  const result = {} as Record<TagCategory, string[]>
  for (const key of TAG_CATEGORIES) {
    result[key] = filters[key].length === ALL_TAGS[key].length ? [] : filters[key]
  }
  return result
}
