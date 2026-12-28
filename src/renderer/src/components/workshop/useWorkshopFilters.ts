import { useEffect, useMemo } from 'react'
import type { WorkshopQueryType, WorkshopSource } from '@shared/types'
import { usePersistentState, useSessionState } from '../../hooks/usePersistentState'
import { parseSearchQuery } from '../../utils/searchQuery'
import {
  DEFAULT_STATE,
  OR_CATEGORIES,
  QUERY_TYPES,
  SOURCES,
  STORAGE_KEY,
  TAG_CATEGORIES,
  loadPublishedRange,
  loadTrendWindow,
  type PublishedRange,
  type TrendWindow,
  assetsShown,
  effectiveTags,
  loadFilters,
  type WorkshopFilterState
} from './workshopFilters'

export type AssetRequest = { assets: 'asset' | 'script'; serial: number } | null

// the request stays with the app, the view is made anew each time it is opened
let takenRequest: AssetRequest = null

export function useWorkshopFilters(creatorFilter: string | null, assetRequest: AssetRequest) {
  const [searchText, setSearchText] = useSessionState(`we-workshop-search:${creatorFilter ?? ''}`, '')
  const searchQuery = useMemo(() => parseSearchQuery(searchText), [searchText])
  const steamSearchText = searchQuery.steamText
  const [queryType, setQueryType] = usePersistentState<WorkshopQueryType>(
    'we-workshop-sort',
    'RankedByPublicationDate',
    (v) => (typeof v === 'string' && QUERY_TYPES.includes(v as WorkshopQueryType) ? (v as WorkshopQueryType) : 'RankedByPublicationDate')
  )
  const [trendWindow, setTrendWindow] = usePersistentState<TrendWindow>('we-workshop-trend-window', 7, loadTrendWindow)
  const [source, setSource] = usePersistentState<WorkshopSource>(
    'we-workshop-source',
    'all',
    (v) => (typeof v === 'string' && SOURCES.includes(v as WorkshopSource) ? (v as WorkshopSource) : 'all')
  )
  const activeSource = creatorFilter ? 'all' : source
  const usesTrendDays = !creatorFilter && activeSource === 'all' && queryType === 'RankedByTrend'
  const [publishedRange, setPublishedRange] = usePersistentState<PublishedRange>(
    'we-workshop-published-range',
    'any',
    loadPublishedRange
  )
  const usesPublishedRange = !creatorFilter && activeSource !== 'subscribed' && !usesTrendDays
  const [filters, setFilters] = usePersistentState(STORAGE_KEY, DEFAULT_STATE, loadFilters)

  function setFilter<K extends keyof WorkshopFilterState>(key: K, value: WorkshopFilterState[K]) {
    setFilters((prev) => ({ ...prev, [key]: value }))
  }

  const assetSerial = assetRequest?.serial
  useEffect(() => {
    if (!assetRequest || assetRequest === takenRequest) return
    takenRequest = assetRequest
    setSource('all')
    setFilters((prev) => ({
      ...prev,
      types: ['Asset'],
      showOnly: [],
      assetTypes: assetRequest.assets === 'script' ? ['Script'] : [],
      assetGenres: [],
      scriptTypes: []
    }))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per request
  }, [assetSerial])

  const effective = useMemo(() => effectiveTags(filters), [filters])

  const steamTags: string[] = [
    ...filters.showOnly,
    ...effective.assetTypes,
    ...effective.assetGenres,
    ...effective.scriptTypes,
    ...OR_CATEGORIES.flatMap((key) =>
      filters.filterMode === 'and' || effective[key].length === 1 ? effective[key] : []
    )
  ]

  const statusFilterCount = [filters.notDownloaded, filters.notInLibrary, filters.notLiked, filters.notDisliked, filters.notFavorited].filter(
    Boolean
  ).length
  const activeCount =
    filters.showOnly.length +
    TAG_CATEGORIES.reduce((sum, key) => sum + effective[key].length, 0) +
    statusFilterCount +
    (filters.sizeFilterMode !== 'none' ? 1 : 0)

  function clearAll() {
    setFilters((prev) => ({ ...DEFAULT_STATE, filterMode: prev.filterMode }))
  }

  const assetSelected = assetsShown(filters)

  return {
    searchText,
    setSearchText,
    searchQuery,
    steamSearchText,
    queryType,
    setQueryType,
    // null where the query takes none
    trendWindow: usesTrendDays ? trendWindow : null,
    setTrendWindow,
    publishedRange: usesPublishedRange ? publishedRange : null,
    setPublishedRange,
    source,
    setSource,
    activeSource,
    filters,
    setFilters,
    setFilter,
    effective,
    steamTags,
    statusFilterCount,
    activeCount,
    clearAll,
    assetSelected
  }
}

export type WorkshopFilterControls = ReturnType<typeof useWorkshopFilters>
