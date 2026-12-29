import type { VotesLost } from '@shared/types'
import { createStore } from './externalStore'

// the setting can change in between, so both kinds can be there at once
const store = createStore<{ gone: string[]; kept: string[] }>({ gone: [], kept: [] })

export function forgetLostVotes(votedAgain: string[]): void {
  const again = new Set(votedAgain)
  const { gone, kept } = store.get()
  store.update({ gone: gone.filter((id) => !again.has(id)), kept: kept.filter((id) => !again.has(id)) })
}

export function addLostVotes({ ids, kept }: VotesLost): void {
  forgetLostVotes(ids)
  const lost = store.get()
  store.update(kept ? { kept: [...lost.kept, ...ids] } : { gone: [...lost.gone, ...ids] })
}

export function dismissLostVotes(): void {
  store.update({ gone: [], kept: [] })
}

export const useLostVotes = store.use
