import { IpcChannels } from '@shared/ipc-channels'
import { playsInEngine, type Playlist, type PlaylistPlaybackState, type ScreenTarget } from '@shared/types'
import { getAllPlaylists } from './playlist.service'
import { getWallpaper } from './library.service'
import { getLweStatus } from './lwe-binary'
import { isLweRunning } from './lwe-instances'
import { ALL_SCREENS } from './lwe-args'
import { mergePlayers, savedScreensFor } from './restore-plan'
import { getAssignments } from './wallpaper-state.service'
import { savedPlayers, store, type SavedPlayer } from './playlist-store'
import { getMainWindow, sendToRenderer } from '../utils/notifyWindow'
import { emitter } from '../utils/emitter'

export interface Player {
  state: PlaylistPlaybackState
  timer: NodeJS.Timeout | null
  scheduleToken: number
  applying: boolean
  applyId: number
  /** The item an apply is putting on the screen, only meaningful while `applying` */
  showingId?: string
  /** The item the playlist itself put on the screen last, the playlist goes on from there after a restart */
  lastShown: string | null
  hold: 'suspended' | 'released' | null
  /** clock modes: the item the clock chose last, so a manual pick holds until the clock moves on */
  clockItem: number | null
  clockWallpaper: string | null
  clockRetryAt: number
  clockFellBack: string | null
  scheduledMode: string | null
  /** The duration the timer waits for, null while something else ends the item */
  armedSec: number | null
  engineBroken: boolean
  /** The order of the round after this one, made early when the next item was looked up (a shuffle is drawn once) */
  nextOrder: { playlistId: string; updatedAt: number; night?: boolean; order: string[] } | null
  /** day / night playlists: the list that was up when last looked, a manual pick from the other one holds until it changes */
  night?: boolean
  dayNightTimer?: NodeJS.Timeout
}

export const players = new Map<ScreenTarget, Player>()
const playback = emitter()

export const onPlaybackStateChanged = playback.on

export interface UpcomingItem {
  screen: ScreenTarget
  itemId: string
}
const upcoming = emitter<UpcomingItem>()

export const onUpcomingItem = upcoming.on
export const emitUpcoming = upcoming.emit

const showing = emitter()

/** An item starts being put on a screen: fresh engines take seconds until the state says it is shown */
export const onItemShowing = showing.on
export const emitItemShowing = showing.emit

export const controls: {
  stop: (screen: ScreenTarget) => unknown
  startOn: (screen: ScreenTarget, playlist: Playlist) => unknown
} = { stop: () => undefined, startOn: () => undefined }

export function idleState(screen: ScreenTarget): PlaylistPlaybackState {
  return { screen, playlistId: null, currentItemId: null, currentIndex: -1, isPlaying: false, order: [] }
}

export function persist(stopped: readonly ScreenTarget[] = [], prune = true): void {
  const live: Record<ScreenTarget, SavedPlayer> = {}
  for (const [screen, p] of players) {
    if (p.state.playlistId) {
      live[screen] = { playlistId: p.state.playlistId, isPlaying: p.state.isPlaying || p.hold === 'suspended', shownId: p.lastShown }
      if (p.hold === 'released') live[screen].released = true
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

let followingServer = false

export function setFollowingServer(on: boolean): void {
  followingServer = on
}

export function isFollowingServer(): boolean {
  return followingServer
}

export function clearTimer(player: Player): void {
  player.scheduleToken++
  if (player.timer) {
    clearTimeout(player.timer)
    player.timer = null
  }
  clearTimeout(player.dayNightTimer)
}

export function emitState(): void {
  if (getMainWindow()) sendToRenderer(IpcChannels.EVENT_PLAYLIST_STATE_CHANGED, getPlaybackStates())
  playback.emit()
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
      hold: null,
      clockItem: null,
      clockWallpaper: null,
      clockRetryAt: 0,
      clockFellBack: null,
      scheduledMode: null,
      armedSec: null,
      engineBroken: false,
      nextOrder: null
    }
    players.set(screen, player)
  }
  return player
}

export function playerCovering(screen: ScreenTarget): Player | undefined {
  return players.get(screen) ?? players.get(ALL_SCREENS)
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
  if (!shown || !playsInEngine(shown.type) || !getLweStatus().installed) return false
  return !isLweRunning(player.state.screen) && !isLweRunning(ALL_SCREENS)
}

export function getPlaybackStates(): PlaylistPlaybackState[] {
  return [...players.values()].map((p) => p.state)
}

/** LAN clients mirror the first of these that has a playlist, so a screen something else took comes last */
export function getShowingStates(): PlaylistPlaybackState[] {
  return [...players.values()]
    .sort((a, b) => Number(a.hold === 'released') - Number(b.hold === 'released'))
    .map(({ state, applying, showingId }) => (applying && showingId ? { ...state, currentItemId: showingId } : state))
}

export function savedScreens(screen?: ScreenTarget): ScreenTarget[] {
  return savedScreensFor(Object.keys(savedPlayers()), screen)
}
