import { queryOptions, useQuery } from '@tanstack/react-query'
import type { ScreenAssignment, ScreenTarget } from '@shared/types'

export const displayTargetsQuery = queryOptions({
  queryKey: ['display-targets'],
  queryFn: () => window.electronAPI.wallpaper.getTargets(),
  staleTime: 30_000
})

export function useDisplayTargets(): { targets: ScreenTarget[]; perScreen: boolean } {
  const { data: targets = ['*'] } = useQuery(displayTargetsQuery)

  return { targets, perScreen: targets.length > 1 || targets[0] !== '*' }
}

const NO_ASSIGNMENTS: ScreenAssignment[] = []

export function useScreenAssignments() {
  const { data = NO_ASSIGNMENTS } = useQuery({
    queryKey: ['screen-assignments'],
    queryFn: () => window.electronAPI.wallpaper.getAssignments(),
    staleTime: 5_000
  })

  return data
}
