import { useEffect, useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { LibraryFilters, WallpaperFolder } from '@shared/types'
import { useAllWallpapers } from '../../hooks/queries'
import { useFavoriteIds } from '../../hooks/useFavorites'
import { useDislikedIds, useVotedIds } from '../../hooks/useVotes'
import type { LibraryFilterState } from './libraryFilters'
import { filterWallpapers, folderTotals, itemsOfFolder, resolutionTotals, showOnlyTotals, statusCounts } from './libraryMatch'

interface Input {
  filters: LibraryFilters
  filterState: LibraryFilterState
  sortBy: LibraryFilters['sortBy']
  folders: WallpaperFolder[]
  activeFolder: string | null
}

function useDownloadBadgeRefresh() {
  const queryClient = useQueryClient()
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const off = window.electronAPI.on.downloadProgress((progress) => {
      if (progress.status === 'completed' || progress.status === 'error') {
        clearTimeout(timer)
        timer = setTimeout(() => void queryClient.invalidateQueries({ queryKey: ['library'] }), 500)
      }
    })
    return () => {
      off()
      clearTimeout(timer)
    }
  }, [queryClient])
}

export function useLibraryItems({ filters, filterState, sortBy, folders, activeFolder }: Input) {
  const votedSet = useVotedIds()
  const dislikedSet = useDislikedIds()
  const favoriteSet = useFavoriteIds()

  useDownloadBadgeRefresh()

  const { data: allWallpapers = [], isLoading } = useQuery({
    queryKey: ['library', filters],
    queryFn: () => window.electronAPI.library.getAll(filters)
  })

  const steamSets = useMemo(
    () => ({ liked: votedSet, disliked: dislikedSet, favorite: favoriteSet }),
    [votedSet, dislikedSet, favoriteSet]
  )
  const filtered = useMemo(
    () => filterWallpapers(allWallpapers, filterState, steamSets),
    [allWallpapers, filterState, steamSets]
  )

  const existingIds = useMemo(() => new Set(allWallpapers.map((w) => w.id)), [allWallpapers])

  const statuses = useMemo(() => statusCounts(allWallpapers, steamSets), [allWallpapers, steamSets])

  const wholeLibrary = useAllWallpapers()
  const unavailableAll = useMemo(() => wholeLibrary.filter((w) => w.unavailable), [wholeLibrary])
  const unavailableNotBackedUp = useMemo(() => unavailableAll.filter((w) => !w.backedUp), [unavailableAll])

  const { inFolders, counts: folderCounts } = useMemo(() => folderTotals(folders, existingIds), [folders, existingIds])
  const unsorted = useMemo(() => filtered.filter((w) => !inFolders.has(w.id)), [filtered, inFolders])
  const allWallpapersForView = useMemo(
    () => itemsOfFolder(filtered, unsorted, folders, activeFolder),
    [filtered, unsorted, activeFolder, folders]
  )

  useEffect(() => {
    if (sortBy !== 'duration' || allWallpapersForView.length === 0) return
    void window.electronAPI.library.probeDurations(allWallpapersForView.map((w) => w.id))
  }, [sortBy, allWallpapersForView])

  const codecFilterOn = filterState.h264Only || filterState.h265Only
  useEffect(() => {
    if (!codecFilterOn) return
    const unknown = allWallpapers.filter((w) => w.type === 'video' && w.videoCodec === undefined)
    if (unknown.length > 0) void window.electronAPI.library.probeDurations(unknown.map((w) => w.id))
  }, [codecFilterOn, allWallpapers])

  const resolutionCounts = useMemo(() => resolutionTotals(allWallpapers), [allWallpapers])
  const showOnlyCounts = useMemo(() => showOnlyTotals(allWallpapers), [allWallpapers])

  const { data: availableTags = [] } = useQuery({
    queryKey: ['library-tags'],
    queryFn: () => window.electronAPI.library.distinctTags()
  })

  return {
    allWallpapers,
    isLoading,
    filtered,
    statusCounts: statuses,
    unavailableNotBackedUp,
    unavailableTotal: unavailableAll.length,
    folderCounts,
    unsorted,
    allWallpapersForView,
    resolutionCounts,
    showOnlyCounts,
    availableTags
  }
}
