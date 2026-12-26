import { useEffect, useMemo } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { loadPageSize, usePersistentState, useSessionState } from '../../hooks/usePersistentState'
import { useResetPageOnChange } from '../../hooks/useResetPageOnChange'
import { useDislikedIds, useVotedIds } from '../../hooks/useVotes'
import { useFavoriteIds } from '../../hooks/useFavorites'
import { useAllWallpapers } from '../../hooks/queries'
import { steamQueryOptions } from '../../utils/steam'
import { isPlayable } from '../../utils/wallpaper'
import { WORKSHOP_STALE_MS, publishedRangeSeconds, trendWindowDays } from './workshopFilters'
import { useIgnoredCreators } from './useIgnoredCreators'
import { filterWorkshopItems, pageOf } from './workshopMatch'
import type { WorkshopFilterControls } from './useWorkshopFilters'

const NEXT_PAGE_RETRY_MS = 30_000

export function useWorkshopResults(creatorFilter: string | null, controls: WorkshopFilterControls) {
  const { searchText, searchQuery, steamSearchText, queryType, activeSource, filters, effective, steamTags } = controls
  const trendDays = controls.trendWindow !== null ? trendWindowDays(controls.trendWindow) : undefined
  const created = controls.publishedRange !== null ? publishedRangeSeconds(controls.publishedRange) : null
  const createdStart = created?.start
  const createdEnd = created?.end
  const [page, setPage] = useSessionState(`we-workshop-page:${creatorFilter ?? ''}`, 1)
  const [pageSize, setPageSize] = usePersistentState('we-workshop-page-size', 50, loadPageSize)
  const [showIgnored, setShowIgnored] = usePersistentState('we-workshop-show-ignored', false, (v) => v === true)

  const votedSet = useVotedIds()
  const dislikedSet = useDislikedIds()
  const favoriteSet = useFavoriteIds()

  useResetPageOnChange([searchText, queryType, trendDays, createdStart, createdEnd, filters, pageSize, creatorFilter, activeSource], setPage)

  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError, isLoading, error } = useInfiniteQuery({
    queryKey: ['workshop', creatorFilter, activeSource, steamSearchText, queryType, trendDays, createdStart, createdEnd, steamTags],
    queryFn: ({ pageParam = 1 }) => {
      const params = {
        searchText: steamSearchText || undefined,
        queryType,
        trendDays,
        createdStart,
        createdEnd,
        source: activeSource,
        tags: steamTags.length > 0 ? steamTags : undefined,
        page: pageParam
      }
      return creatorFilter
        ? window.electronAPI.workshop.queryByCreator(creatorFilter, params)
        : window.electronAPI.workshop.query(params)
    },
    getNextPageParam: (lastPage, allPages) => {
      const fetched = allPages.length * 50
      return fetched < lastPage.totalResults ? allPages.length + 1 : undefined
    },
    initialPageParam: 1,
    staleTime: WORKSHOP_STALE_MS,
    ...steamQueryOptions
  })

  const allItems = useMemo(() => data?.pages.flatMap((p) => p.items) ?? [], [data])
  const itemById = useMemo(() => new Map(allItems.map((i) => [i.publishedFileId, i])), [allItems])

  const libraryWallpapers = useAllWallpapers()
  const { playableSet, libraryIdSet } = useMemo(() => {
    const playable = new Set<string>()
    const library = new Set<string>()
    for (const w of libraryWallpapers) {
      library.add(w.id)
      if (isPlayable(w)) playable.add(w.id)
    }
    return { playableSet: playable, libraryIdSet: library }
  }, [libraryWallpapers])

  const { ignoredCreatorSet, toggleIgnoreCreator } = useIgnoredCreators()

  const sets = useMemo(
    () => ({ playable: playableSet, library: libraryIdSet, liked: votedSet, disliked: dislikedSet, favorite: favoriteSet }),
    [playableSet, libraryIdSet, votedSet, dislikedSet, favoriteSet]
  )
  const tagFiltered = useMemo(
    () => filterWorkshopItems(allItems, { filters, effective, searchQuery, sets }),
    [allItems, searchQuery, filters, effective, sets]
  )

  const totalFiltered = tagFiltered.length
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize))
  const safePage = Math.min(page, totalPages)
  const { pageIgnoredItems, paginatedItems } = useMemo(
    () => pageOf(tagFiltered, safePage, pageSize, ignoredCreatorSet, showIgnored),
    [tagFiltered, safePage, pageSize, ignoredCreatorSet, showIgnored]
  )

  const totalResults = data?.pages[0]?.totalResults ?? 0
  const needMore = totalFiltered < page * pageSize && allItems.length < totalResults
  useEffect(() => {
    if (!needMore || !hasNextPage || isFetchingNextPage) return
    if (!isFetchNextPageError) {
      void fetchNextPage()
      return
    }
    // asking again at once would keep Steam's rate limit going
    const timer = setTimeout(() => void fetchNextPage(), NEXT_PAGE_RETRY_MS)
    return () => { clearTimeout(timer) }
  }, [needMore, hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage])

  return {
    isLoading,
    error,
    isFetchingNextPage,
    hasNextPage,
    allItems,
    itemById,
    playableSet,
    libraryIdSet,
    ignoredCreatorSet,
    toggleIgnoreCreator,
    page,
    setPage,
    pageSize,
    setPageSize,
    showIgnored,
    setShowIgnored,
    tagFiltered,
    totalFiltered,
    totalPages,
    safePage,
    totalResults,
    pageIgnoredItems,
    paginatedItems
  }
}

export type WorkshopResults = ReturnType<typeof useWorkshopResults>
