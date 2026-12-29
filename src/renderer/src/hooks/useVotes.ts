import { useCallback, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ipcMessage } from '@shared/ipcError'
import type { ItemVote } from '@shared/types'
import { WARNING, useToast } from '../components/common/Toast'
import { forgetLostVotes } from './useLostVotesNotice'
import { useSteamBatch, useSteamIds } from './useSteamIds'

export const VOTED_IDS_KEY = ['steam-voted-ids']
export const DISLIKED_IDS_KEY = ['steam-disliked-ids']

export function useVotedIds(): Set<string> {
  return useSteamIds(VOTED_IDS_KEY, () => window.electronAPI.steam.getVotedIds())
}

export function useDislikedIds(): Set<string> {
  return useSteamIds(DISLIKED_IDS_KEY, () => window.electronAPI.steam.getDislikedIds())
}

function useRecordVotes(): (ids: string[], up: boolean) => void {
  const queryClient = useQueryClient()
  return useCallback(
    (ids: string[], up: boolean) => {
      if (ids.length === 0) return
      const changed = new Set(ids)
      // a list nobody shows may be gone from the cache, it is then read again as a whole
      const put = (old?: string[]) => old && [...new Set([...old, ...ids])]
      const drop = (old?: string[]) => old?.filter((id) => !changed.has(id))
      queryClient.setQueryData<string[]>(VOTED_IDS_KEY, up ? put : drop)
      queryClient.setQueryData<string[]>(DISLIKED_IDS_KEY, up ? drop : put)
      for (const id of ids) queryClient.setQueryData<ItemVote>(['steam-vote', id], { liked: up, disliked: !up })
      forgetLostVotes(ids)
    },
    [queryClient]
  )
}

export function useVoteAction(onError?: (message: string) => void) {
  const { showToast } = useToast()
  const recordVotes = useRecordVotes()
  const [pending, setPending] = useState<'like' | 'dislike' | null>(null)
  const report = onError ?? ((message: string) => { showToast(message, WARNING) })

  async function vote(id: string, up: boolean): Promise<boolean> {
    if (pending) return false
    setPending(up ? 'like' : 'dislike')
    try {
      await window.electronAPI.steam.vote(id, up)
      recordVotes([id], up)
      return true
    } catch (err) {
      report(ipcMessage(err))
      return false
    } finally {
      setPending(null)
    }
  }

  return { vote, isLiking: pending === 'like', isDisliking: pending === 'dislike' }
}

export function useBatchVote(): (ids: string[], up: boolean) => Promise<void> {
  const runBatch = useSteamBatch()
  const recordVotes = useRecordVotes()

  return (ids, up) =>
    runBatch(
      ids,
      async (id) => {
        await window.electronAPI.steam.vote(id, up)
        // not at the end: a long batch hears about lost votes while it still runs
        recordVotes([id], up)
      },
      up
        ? { start: 'vote.liking', done: 'vote.likedCount', someFailed: 'vote.likedSomeFailed' }
        : { start: 'vote.disliking', done: 'vote.dislikedCount', someFailed: 'vote.dislikedSomeFailed' }
    )
}
