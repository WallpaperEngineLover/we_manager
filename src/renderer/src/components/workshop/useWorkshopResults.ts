import { useEffect, useMemo, useState } from 'react'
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
const TYPING_MS = 300

// a query per letter would use up Steam's request budget; another list takes its own text at once
function useTypedText(text: string, list: string): string {
  const [settled, setSettled] = useState({ text, list })
  if (settled.list !== list) setSettled({ text, list })
  useEffect(() => {
    if (settled.text === text) return
    const timer = setTimeout(() => { setSettled({ text, list }) }, TYPING_MS)
    return () => { clearTimeout(timer) }
  }, [settled, text, list])
  return settled.list === list ? settled.text : text
}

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

  // Steam only searches the whole Workshop, not a user's lists
  const isUserList = !!creatorFilter || activeSource === 'subscribed'
  const typedText = useTypedText(steamSearchText, `${activeSource}:${creatorFilter ?? ''}`)
  const steamText = isUserList ? '' : typedText

  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError, isLoading, error, refetch } = useInfiniteQuery({
    queryKey: ['workshop', creatorFilter, activeSource, steamText, queryType, trendDays, createdStart, createdEnd, steamTags],
    queryFn: ({ pageParam = 1 }) => {
      const params = {
        searchText: steamText || undefined,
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

  // new uploads move the list between two pages, which then hold the same item
  const itemById = useMemo(() => new Map(data?.pages.flatMap((p) => p.items).map((i) => [i.publishedFileId, i])), [data])
  const allItems = useMemo(() => [...itemById.values()], [itemById])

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
  const anyTerms = useMemo(() => (isUserList ? steamSearchText.toLowerCase().split(' ').filter(Boolean) : []), [isUserList, steamSearchText])
  const tagFiltered = useMemo(
    () => filterWorkshopItems(allItems, { filters, effective, searchQuery, sets, anyTerms }),
    [allItems, searchQuery, filters, effective, sets, anyTerms]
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
    refetch,
    fetchNextPage,
    mayFindMore: isFetchingNextPage || (needMore && hasNextPage),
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
