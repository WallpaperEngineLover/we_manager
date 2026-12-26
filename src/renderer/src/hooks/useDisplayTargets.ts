import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { ScreenAssignment, ScreenTarget } from '@shared/types'

export function useDisplayTargets(): { targets: ScreenTarget[]; perScreen: boolean } {
  const queryClient = useQueryClient()
  const { data: targets = ['*'] } = useQuery({
    queryKey: ['display-targets'],
    queryFn: () => window.electronAPI.wallpaper.getTargets(),
    staleTime: 30_000
  })

  useEffect(() => {
    return window.electronAPI.on.displayChanged(() => {
      void queryClient.invalidateQueries({ queryKey: ['display-targets'] })
    })
  }, [queryClient])

  return { targets, perScreen: targets.length > 1 || targets[0] !== '*' }
}

const NO_ASSIGNMENTS: ScreenAssignment[] = []

export function useScreenAssignments() {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: ['screen-assignments'],
    queryFn: () => window.electronAPI.wallpaper.getAssignments(),
    staleTime: 5_000
  })

  useEffect(() => {
    return window.electronAPI.on.displayChanged(() => {
      void queryClient.invalidateQueries({ queryKey: ['screen-assignments'] })
    })
  }, [queryClient])

  return query.data ?? NO_ASSIGNMENTS
}
