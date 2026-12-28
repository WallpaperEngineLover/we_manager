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
  migrateResolutionSelection,
  savedResolutions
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
export const TREND_DAYS = [1, 7, 30, 90, 180, 365] as const
export type TrendDays = (typeof TREND_DAYS)[number]
/** a preset day count, or a custom 'YYYY-MM-DD' start date */
export type TrendWindow = TrendDays | string
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const DAY_MS = 86_400_000
// the most ISteamUGC::SetRankedByTrendDays takes
export const MAX_TREND_DAYS = 365

export function loadTrendWindow(stored: unknown): TrendWindow {
  if (TREND_DAYS.includes(stored as TrendDays)) return stored as TrendDays
  if (typeof stored === 'string' && isRealDate(stored)) return stored < earliestTrendDate() ? MAX_TREND_DAYS : stored
  return 7
}

export function earliestTrendDate(now = new Date()): string {
  return isoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (MAX_TREND_DAYS - 1)))
}

const pad = (n: number) => String(n).padStart(2, '0')

export function isoDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function parseIsoDate(value: string): Date | null {
  const m = ISO_DATE.exec(value)
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null
}

/** a date field reports 0002-05-01 after the first digit of the year */
export function isRealDate(value: string): boolean {
  return ISO_DATE.test(value) && Number(value.slice(0, 4)) >= 2000
}

// a start date counts itself and today, so picking today means one day
export function trendWindowDays(window: TrendWindow, now = new Date()): number {
  if (typeof window === 'number') return window
  const since = parseIsoDate(window)
  if (!since) return 7
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.min(MAX_TREND_DAYS, Math.max(1, Math.round((today.getTime() - since.getTime()) / DAY_MS) + 1))
}
/** 'any', a preset of the last N days, or a custom 'YYYY-MM-DD' range where either end may be empty */
export type PublishedRange = 'any' | TrendDays | { from: string; to: string }

export function loadPublishedRange(stored: unknown): PublishedRange {
  if (TREND_DAYS.includes(stored as TrendDays)) return stored as TrendDays
  if (stored && typeof stored === 'object') {
    const { from, to } = stored as Record<string, unknown>
    const valid = (v: unknown) => v === '' || (typeof v === 'string' && isRealDate(v))
    if (valid(from) && valid(to) && (from || to)) return { from: from as string, to: to as string }
  }
  return 'any'
}

const seconds = (date: Date) => Math.floor(date.getTime() / 1000)

const endOfDay = (date: Date) => seconds(new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1)) - 1

// unix seconds for Steam's created date range; the end date counts as a whole day.
// Both ends are always sent: an open end (u32 max) made every query fail with a generic Steam error.
export function publishedRangeSeconds(range: PublishedRange, now = new Date()): { start: number; end: number } | null {
  if (range === 'any') return null
  if (typeof range === 'number') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (range - 1))
    return { start: seconds(start), end: endOfDay(now) }
  }
  const from = parseIsoDate(range.from)
  const to = parseIsoDate(range.to)
  if (!from && !to) return null
  return {
    start: from ? seconds(from) : 0,
    end: endOfDay(to ?? now)
  }
}

export const SOURCES: WorkshopSource[] = ['all', 'subscribed', 'friendsFavorites', 'friendsCreated', 'followed']
const STORAGE_VERSION = 3

export const ALL_TAGS = {
  types: WE_TYPES,
  assetTypes: WE_ASSET_TYPES,
  assetGenres: WE_ASSET_GENRES,
  scriptTypes: WE_SCRIPT_TYPES,
  ageRatings: WE_AGE_RATINGS,
  resolutions: ALL_RESOLUTION_TAGS,
  genres: WE_GENRES
}
export type TagCategory = keyof typeof ALL_TAGS
export const TAG_CATEGORIES = Object.keys(ALL_TAGS) as TagCategory[]
const ASSET_CATEGORIES: TagCategory[] = ['assetTypes', 'assetGenres', 'scriptTypes']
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
  if ('resolutions' in parsed) state.resolutions = savedResolutions(parsed.resolutions)
  return state
}

export function assetsShown({ types }: WorkshopFilterState): boolean {
  return types.includes('Asset') || types.length === 0
}

export function effectiveTags(filters: WorkshopFilterState): Record<TagCategory, string[]> {
  const result = {} as Record<TagCategory, string[]>
  for (const key of TAG_CATEGORIES) {
    const hidden = ASSET_CATEGORIES.includes(key) && !assetsShown(filters)
    result[key] = hidden || filters[key].length === ALL_TAGS[key].length ? [] : filters[key]
  }
  return result
}
