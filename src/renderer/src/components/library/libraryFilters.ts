import type { Dispatch, SetStateAction } from 'react'
import type { LibraryFilters } from '@shared/types'
import { WE_TYPES, migrateResolutionSelection } from '../../constants/weFilters'
import { usePersistentState, useSessionState } from '../../hooks/usePersistentState'

export interface LibraryFilterState extends Record<FlagKey, boolean> {
  types: string[]
  ageRatings: string[]
  genres: string[]
  showOnly: string[]
  resolutions: string[]
  sources: string[]
}

export const DEFAULT_STATE: LibraryFilterState = {
  types: [],
  ageRatings: [],
  genres: [],
  showOnly: [],
  resolutions: [],
  sources: [],
  playingOnly: false,
  ownOnly: false,
  failedOnly: false,
  likedOnly: false,
  dislikedOnly: false,
  favoritesOnly: false,
  unavailableOnly: false,
  outdatedBackupOnly: false,
  damagedOnly: false,
  hdrOnly: false,
  hrtfOnly: false,
  h264Only: false,
  h265Only: false
}

function loadFilters(stored: unknown): LibraryFilterState {
  const parsed = stored as Partial<LibraryFilterState>
  // what plays now is a question for the moment, not a filter to start the app with
  return { ...DEFAULT_STATE, ...parsed, playingOnly: false, resolutions: migrateResolutionSelection(parsed.resolutions) }
}

export const TYPE_MAP: Record<string, string> = {
  Scene: 'scene',
  Video: 'video',
  Web: 'web',
  Application: 'application',
  Image: 'image'
}
export const RATING_MAP: Record<string, string> = {
  Everyone: 'everyone',
  Questionable: 'questionable',
  Mature: 'mature',
  Uncategorized: 'uncategorized'
}
export const SOURCE_MAP: Record<string, string> = {
  Workshop: 'workshop',
  Backup: 'backup',
  Local: 'local'
}

 interface SortState {
  sortBy: LibraryFilters['sortBy']
  sortDir: 'asc' | 'desc'
}

const DEFAULT_SORT: SortState = { sortBy: 'updatedAt', sortDir: 'desc' }

// the Workshop has no picture type, only the library does
export const LIBRARY_TYPES = [...WE_TYPES, 'Image'].filter((tag) => tag in TYPE_MAP)
export const SOURCES = Object.keys(SOURCE_MAP)

// Steam hands tags back in the case they were made in ("Audio Responsive" before, "Audio responsive" now)
export function hasTag(tags: string[], tag: string): boolean {
  const lower = tag.toLowerCase()
  return tags.some((candidate) => candidate.toLowerCase() === lower)
}

const STATUS_FLAG_KEYS = [
  'playingOnly',
  'ownOnly',
  'failedOnly',
  'likedOnly',
  'dislikedOnly',
  'favoritesOnly',
  'unavailableOnly',
  'outdatedBackupOnly',
  'damagedOnly'
] as const
const FEATURE_FLAG_KEYS = ['hdrOnly', 'hrtfOnly', 'h264Only', 'h265Only'] as const

export type FlagKey = (typeof STATUS_FLAG_KEYS)[number] | (typeof FEATURE_FLAG_KEYS)[number]

export function filterControls(filterState: LibraryFilterState, setFilterState: Dispatch<SetStateAction<LibraryFilterState>>) {
  function setFilter<K extends keyof LibraryFilterState>(key: K, value: LibraryFilterState[K]) {
    setFilterState((prev) => ({ ...prev, [key]: value }))
  }

  function toggleFlag(key: FlagKey) {
    setFilterState((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const flagCount = STATUS_FLAG_KEYS.filter((key) => filterState[key]).length
  const featureCount = FEATURE_FLAG_KEYS.filter((key) => filterState[key]).length
  const activeCount =
    filterState.types.length +
    filterState.ageRatings.length +
    filterState.genres.length +
    filterState.showOnly.length +
    filterState.resolutions.length +
    filterState.sources.length +
    flagCount +
    featureCount

  return { filterState, resetFilters: () => { setFilterState(DEFAULT_STATE) }, setFilter, toggleFlag, flagCount, featureCount, activeCount }
}

export type FilterControls = ReturnType<typeof filterControls>

export function useLibraryFilters() {
  const [search, setSearch] = useSessionState('we-library-search', '')
  const [sort, setSort] = usePersistentState('we-library-sort', DEFAULT_SORT)
  const [filterState, setFilterState] = usePersistentState('we-library-filters', DEFAULT_STATE, loadFilters)

  const videoOnly = filterState.types.length === 1 && TYPE_MAP[filterState.types[0]] === 'video'
  const sortBy = sort.sortBy === 'duration' && !videoOnly ? DEFAULT_SORT.sortBy : sort.sortBy

  const filters: LibraryFilters = {
    sortBy,
    sortDir: sort.sortDir,
    searchText: search || undefined,
    type:
      filterState.types.length === 1
        ? (TYPE_MAP[filterState.types[0]] as LibraryFilters['type'])
        : undefined,
    contentRating:
      filterState.ageRatings.length === 1
        ? (RATING_MAP[filterState.ageRatings[0]] as LibraryFilters['contentRating'])
        : undefined
  }

  return {
    ...filterControls(filterState, setFilterState),
    search,
    setSearch,
    sort,
    setSort,
    videoOnly,
    sortBy,
    filters
  }
}

export type LibraryFilterControls = ReturnType<typeof useLibraryFilters>
