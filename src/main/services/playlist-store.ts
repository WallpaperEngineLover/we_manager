import { openStore } from '../utils/safeStore'
import type { ScreenTarget } from '@shared/types'
import { type LogonEntry } from '@shared/playlistSchedule'
import { ALL_SCREENS } from './lwe-args'

export interface SavedPlayer {
  playlistId: string
  isPlaying: boolean
  shownId?: string | null
  released?: boolean
}

 interface PlaybackStore {
  /** Written by older versions, which only had the one player */
  activePlaylistId: string | null
  isPlaying: boolean
  players: Record<ScreenTarget, SavedPlayer> | null
  /** per playlist: the item the last login session started with */
  logon: Record<string, LogonEntry>
}

export const store = openStore<PlaybackStore>({
  name: 'playlist-playback',
  defaults: { activePlaylistId: null, isPlaying: false, players: null, logon: {} }
})

export function savedPlayers(): Record<ScreenTarget, SavedPlayer> {
  const saved = store.get('players')
  if (saved) return saved
  const legacyId = store.get('activePlaylistId')
  return legacyId ? { [ALL_SCREENS]: { playlistId: legacyId, isPlaying: store.get('isPlaying') } } : {}
}
