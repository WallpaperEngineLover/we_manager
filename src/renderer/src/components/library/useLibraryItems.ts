import { useEffect, useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { matchingWallpapers } from '@shared/libraryFilter'
import type { LibraryFilters, WallpaperFolder } from '@shared/types'
import type { LibraryFilterState } from './libraryFilters'
import { folderTotals, itemsOfFolder } from './libraryMatch'
import { useFilteredWallpapers } from './useWallpaperFilters'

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
  useDownloadBadgeRefresh()

  const { sortDir, type, contentRating, searchText } = filters
  const { data: wholeLibrary = [], isLoading } = useQuery({
    queryKey: ['library', { sortBy, sortDir }],
    queryFn: () => window.electronAPI.library.getAll({ sortBy, sortDir })
  })
  const allWallpapers = useMemo(
    () => matchingWallpapers(wholeLibrary, { type, contentRating, searchText }),
    [wholeLibrary, type, contentRating, searchText]
  )

  const { filtered, statusCounts, resolutionCounts, showOnlyCounts } = useFilteredWallpapers(allWallpapers, filterState)

  const existingIds = useMemo(() => new Set(allWallpapers.map((w) => w.id)), [allWallpapers])

  const unavailableAll = useMemo(() => wholeLibrary.filter((w) => w.unavailable), [wholeLibrary])
  const unavailableNotBackedUp = useMemo(() => unavailableAll.filter((w) => !w.backedUp), [unavailableAll])

  const { inFolders, counts: folderCounts } = useMemo(() => folderTotals(folders, existingIds), [folders, existingIds])
  const unsorted = useMemo(() => filtered.filter((w) => !inFolders.has(w.id)), [filtered, inFolders])
  const allWallpapersForView = useMemo(
    // wherever they are sorted, the few that play are shown together
    () => (filterState.playingOnly ? filtered : itemsOfFolder(filtered, unsorted, folders, activeFolder)),
    [filtered, unsorted, activeFolder, folders, filterState.playingOnly]
  )

  useEffect(() => {
    if (sortBy !== 'duration' || allWallpapersForView.length === 0) return
    void window.electronAPI.library.probeDurations(allWallpapersForView.map((w) => w.id))
  }, [sortBy, allWallpapersForView])

  const { data: availableTags = [] } = useQuery({
    queryKey: ['library', 'tags'],
    queryFn: () => window.electronAPI.library.distinctTags()
  })

  return {
    allWallpapers,
    isLoading,
    isLibraryEmpty: wholeLibrary.length === 0,
    filtered,
    statusCounts,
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
