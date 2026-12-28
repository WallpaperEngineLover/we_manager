import { useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useConfig } from '../../hooks/queries'

export function useIgnoredCreators() {
  const queryClient = useQueryClient()
  const ignoredCreators = useConfig()?.ignoredCreators
  const ignoredCreatorSet = useMemo(() => new Set(ignoredCreators), [ignoredCreators])

  async function toggleIgnoreCreator(creatorSteamId: string) {
    if (ignoredCreatorSet.has(creatorSteamId)) {
      await window.electronAPI.config.unignoreCreator(creatorSteamId)
    } else {
      await window.electronAPI.config.ignoreCreator(creatorSteamId)
    }
    void queryClient.invalidateQueries({ queryKey: ['config'] })
  }

  return { ignoredCreatorSet, toggleIgnoreCreator }
}
