import { useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'

export function useIgnoredCreators() {
  const queryClient = useQueryClient()
  const { data: ignoredCreators = [] } = useQuery({
    queryKey: ['ignored-creators'],
    queryFn: () => window.electronAPI.config.get().then((cfg) => cfg.ignoredCreators)
  })
  const ignoredCreatorSet = useMemo(() => new Set(ignoredCreators), [ignoredCreators])

  async function toggleIgnoreCreator(creatorSteamId: string) {
    if (ignoredCreatorSet.has(creatorSteamId)) {
      await window.electronAPI.config.unignoreCreator(creatorSteamId)
    } else {
      await window.electronAPI.config.ignoreCreator(creatorSteamId)
    }
    void queryClient.invalidateQueries({ queryKey: ['ignored-creators'] })
  }

  return { ignoredCreatorSet, toggleIgnoreCreator }
}
