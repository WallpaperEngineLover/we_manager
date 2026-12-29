import { useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { FavoriteFailure, FavoriteStatus } from '@shared/types'
import { ipcMessage } from '@shared/ipcError'
import { WARNING, useToast } from '../components/common/Toast'
import { useBusy } from './useBusy'
import { useSteamBatch, useSteamIds } from './useSteamIds'

export const FAVORITE_IDS_KEY = ['steam-favorite-ids']
export const FAVORITE_STATUS_KEY = ['steam-favorite-status']

const NO_STATUS: FavoriteStatus = { failed: {}, checking: [] }

export function useFavoriteStatus(): FavoriteStatus {
  const { data } = useQuery({
    queryKey: FAVORITE_STATUS_KEY,
    queryFn: () => window.electronAPI.steam.getFavoriteStatus(),
    staleTime: Infinity
  })
  return data ?? NO_STATUS
}

export function useItemFavoriteStatus(id: string): { failure: FavoriteFailure | undefined; checking: boolean } {
  const status = useFavoriteStatus()
  return { failure: status.failed[id], checking: status.checking.includes(id) }
}

export function useFavoriteIds(): Set<string> {
  return useSteamIds(FAVORITE_IDS_KEY, () => window.electronAPI.steam.getFavoriteIds())
}

function useRecordFavorites(): (ids: string[], add: boolean) => void {
  const queryClient = useQueryClient()
  return useCallback(
    (ids: string[], add: boolean) => {
      if (ids.length === 0) return
      const changed = new Set(ids)
      queryClient.setQueryData<string[]>(FAVORITE_IDS_KEY, (old) =>
        add ? old && [...new Set([...old, ...ids])] : old?.filter((id) => !changed.has(id))
      )
    },
    [queryClient]
  )
}

export function useFavoriteAction(onError?: (message: string) => void) {
  const { showToast } = useToast()
  const recordFavorites = useRecordFavorites()
  const [pending, run] = useBusy()
  const report = onError ?? ((message: string) => { showToast(message, WARNING) })

  async function setFavorite(id: string, add: boolean): Promise<void> {
    if (pending) return
    await run(async () => {
      try {
        await window.electronAPI.steam.favorite(id, add)
        recordFavorites([id], add)
      } catch (err) {
        report(ipcMessage(err))
      }
    })
  }

  return { setFavorite, isPending: pending }
}

export function useBatchFavorite(): (ids: string[], add: boolean) => Promise<void> {
  const runBatch = useSteamBatch()
  const recordFavorites = useRecordFavorites()

  return (ids, add) =>
    runBatch(
      ids,
      (id) => window.electronAPI.steam.favorite(id, add),
      add
        ? { start: 'favorite.adding', done: 'favorite.addedCount', someFailed: 'favorite.addedSomeFailed' }
        : { start: 'favorite.removing', done: 'favorite.removedCount', someFailed: 'favorite.removedSomeFailed' },
      (confirmedIds) => { recordFavorites(confirmedIds, add) }
    )
}
