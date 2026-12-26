import { useEffect, useMemo, useState } from 'react'
import { shownWallpaperIds } from '@shared/splitScreen'
import type { WallpaperMeta } from '@shared/types'
import { useConfig } from '../../hooks/queries'
import { useScreenAssignments } from '../../hooks/useDisplayTargets'
import { useFavoriteIds } from '../../hooks/useFavorites'
import { useDislikedIds, useVotedIds } from '../../hooks/useVotes'
import { DEFAULT_STATE, filterControls, type LibraryFilterState } from './libraryFilters'
import { filterWallpapers, resolutionTotals, showOnlyTotals, statusCounts } from './libraryMatch'

function usePlayingIds(): Set<string> {
  const assignments = useScreenAssignments()
  const splitScreens = useConfig()?.splitScreens
  return useMemo(() => shownWallpaperIds(assignments, splitScreens), [assignments, splitScreens])
}

export function useFilteredWallpapers(all: WallpaperMeta[], filterState: LibraryFilterState, counted = all) {
  const liked = useVotedIds()
  const disliked = useDislikedIds()
  const favorite = useFavoriteIds()
  const playing = usePlayingIds()
  const steamSets = useMemo(() => ({ liked, disliked, favorite, playing }), [liked, disliked, favorite, playing])

  const codecFilterOn = filterState.h264Only || filterState.h265Only
  useEffect(() => {
    if (!codecFilterOn) return
    const unknown = all.filter((w) => w.type === 'video' && w.videoCodec === undefined)
    if (unknown.length > 0) void window.electronAPI.library.probeDurations(unknown.map((w) => w.id))
  }, [codecFilterOn, all])

  return {
    filtered: useMemo(() => filterWallpapers(all, filterState, steamSets), [all, filterState, steamSets]),
    statusCounts: useMemo(() => statusCounts(counted, steamSets), [counted, steamSets]),
    resolutionCounts: useMemo(() => resolutionTotals(counted), [counted]),
    showOnlyCounts: useMemo(() => showOnlyTotals(counted), [counted])
  }
}

const NONE: WallpaperMeta[] = []

export function useWallpaperFilters(all: WallpaperMeta[], panelOpen: boolean) {
  const [filterState, setFilterState] = useState(DEFAULT_STATE)
  const counted = panelOpen ? all : NONE
  const result = useFilteredWallpapers(all, filterState, counted)
  const availableTags = useMemo(() => [...new Set(counted.flatMap((w) => w.tags))].sort((a, b) => a.localeCompare(b)), [counted])
  const unavailableNotBackedUp = useMemo(() => counted.filter((w) => w.unavailable && !w.backedUp), [counted])
  return { controls: filterControls(filterState, setFilterState), items: { ...result, availableTags, unavailableNotBackedUp } }
}
