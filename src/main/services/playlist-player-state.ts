import { IpcChannels } from '@shared/ipc-channels'
import type { Playlist, PlaylistPlaybackState, ScreenTarget } from '@shared/types'
import { getAllPlaylists } from './playlist.service'
import { getWallpaper } from './library.service'
import { getLweStatus } from './lwe-binary'
import { isLweRunning } from './lwe-instances'
import { ALL_SCREENS } from './lwe-args'
import { mergePlayers, savedScreensFor } from './restore-plan'
import { getAssignments } from './wallpaper-state.service'
import { savedPlayers, store, type SavedPlayer } from './playlist-store'
import { getMainWindow, sendToRenderer } from '../utils/notifyWindow'

export interface Player {
  state: PlaylistPlaybackState
  timer: NodeJS.Timeout | null
  scheduleToken: number
  applying: boolean
  applyId: number
  /** The item the playlist itself put on the screen last, the playlist goes on from there after a restart */
  lastShown: string | null
  suspended: boolean
  /** clock modes: the item the clock chose last, so a manual pick holds until the clock moves on */
  clockItem: number | null
  clockWallpaper: string | null
  clockRetryAt: number
  clockFellBack: string | null
  scheduledMode: string | null
}

export const players = new Map<ScreenTarget, Player>()
const listeners = new Set<() => void>()

export const controls: {
  stop: (screen: ScreenTarget) => unknown
  startOn: (screen: ScreenTarget, playlist: Playlist) => unknown
} = { stop: () => undefined, startOn: () => undefined }

export function onPlaybackStateChanged(cb: () => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

export function idleState(screen: ScreenTarget): PlaylistPlaybackState {
  return { screen, playlistId: null, currentItemId: null, currentIndex: -1, isPlaying: false, order: [] }
}

export function persist(stopped: readonly ScreenTarget[] = [], prune = true): void {
  const live: Record<ScreenTarget, SavedPlayer> = {}
  for (const [screen, p] of players) {
    if (p.state.playlistId) {
      live[screen] = { playlistId: p.state.playlistId, isPlaying: p.state.isPlaying || p.suspended, shownId: p.lastShown }
    }
  }
  const existing = prune ? new Set(getAllPlaylists().map((playlist) => playlist.id)) : null
  const saved = Object.fromEntries(Object.entries(savedPlayers()).filter(([, player]) => !existing || existing.has(player.playlistId)))
  store.set('players', mergePlayers(saved, live, [...stopped, ...players.keys()]))
}

export function savePlayers(): void {
  try {
    persist([], false)
  } catch (err) {
    console.error('[PlaylistPlayer] Could not save the playlist state:', err)
  }
}

export function clearTimer(player: Player): void {
  player.scheduleToken++
  if (player.timer) {
    clearTimeout(player.timer)
    player.timer = null
  }
}

export function emitState(): void {
  if (getMainWindow()) sendToRenderer(IpcChannels.EVENT_PLAYLIST_STATE_CHANGED, getPlaybackStates())
  for (const cb of listeners) cb()
}

export function playerFor(screen: ScreenTarget): Player {
  let player = players.get(screen)
  if (!player) {
    player = {
      state: idleState(screen),
      timer: null,
      scheduleToken: 0,
      applying: false,
      applyId: 0,
      lastShown: null,
      suspended: false,
      clockItem: null,
      clockWallpaper: null,
      clockRetryAt: 0,
      clockFellBack: null,
      scheduledMode: null
    }
    players.set(screen, player)
  }
  return player
}

export function selectPlayers(screen?: ScreenTarget): Player[] {
  if (screen === undefined || screen === ALL_SCREENS) return [...players.values()]
  const player = players.get(screen)
  return player ? [player] : []
}

export function assignedId(screen: ScreenTarget): string | undefined {
  const assigned = getAssignments()

  return assigned[screen] ?? assigned[ALL_SCREENS]
}

export function owns(player: Player): boolean {
  return player.lastShown !== null && assignedId(player.state.screen) === player.lastShown
}

export function engineLost(player: Player): boolean {
  const shown = player.lastShown ? getWallpaper(player.lastShown) : null
  if (!shown || !['scene', 'video', 'web'].includes(shown.type) || !getLweStatus().installed) return false
  return !isLweRunning(player.state.screen) && !isLweRunning(ALL_SCREENS)
}

export function getPlaybackStates(): PlaylistPlaybackState[] {
  return [...players.values()].map((p) => p.state)
}

export function savedScreens(screen?: ScreenTarget): ScreenTarget[] {
  return savedScreensFor(Object.keys(savedPlayers()), screen)
}
