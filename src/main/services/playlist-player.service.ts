import type { Playlist, PlaylistPlaybackState, ScreenTarget } from '@shared/types'
import { getAllPlaylists, getPlaylist } from './playlist.service'
import { getLweStatus } from './lwe-binary'
import { ALL_SCREENS } from './lwe-args'
import { getAutostartPlaylistId, getSkipPlaylistResume } from './config.service'
import { playlistSkipScreens } from './restore-plan'
import {
  expandScreen,
  getDisplayTargets,
  setBusyWallpaperSource,
  registerDisplayCollaborators
} from './display.service'
import { savedPlayers, store } from './playlist-store'
import { buildOrder, clockIndex, clockMode, findItem, itemVolume, logonItem, rotationFilter } from './playlist-order'
import {
  controls,
  players,
  assignedId,
  clearTimer,
  emitState,
  engineLost,
  getPlaybackStates,
  idleState,
  onPlaybackStateChanged,
  owns,
  persist,
  playerFor,
  savedScreens,
  selectPlayers,
  type Player
} from './playlist-player-state'
import { advance, holdClock, noteClockApply, scheduleNext, showCurrent } from './playlist-run'

export { onPlaybackStateChanged, getPlaybackStates }

function startOn(screen: ScreenTarget, playlist: Playlist, paused = false, shownId?: string | null): PlaylistPlaybackState {
  const player = playerFor(screen)
  clearTimer(player)
  const order = buildOrder(playlist)
  const at = paused && shownId ? order.indexOf(shownId) : -1
  const mode = clockMode(playlist)
  const clock = mode ? clockIndex(playlist, mode) : null
  player.lastShown = at >= 0 ? order[at] : null
  player.suspended = false
  player.applying = false
  player.applyId++
  player.clockItem = null
  player.clockWallpaper = null
  player.clockRetryAt = 0
  player.clockFellBack = null
  player.state = {
    screen,
    playlistId: playlist.id,
    currentItemId: owns(player) ? player.lastShown : null,
    currentIndex: clock ?? (at >= 0 ? at : playlist.settings.mode === 'logon' && playlist.items.length > 1 ? logonItem(playlist) : 0),
    isPlaying: !paused,
    order
  }
  if (paused) return player.state

  void showCurrent(player, playlist, undefined, (shown) => {
    if (clock !== null) noteClockApply(player, playlist, clock, shown)
  })
  return player.state
}

export function startPlaylist(id: string, screen?: ScreenTarget): PlaylistPlaybackState[] {
  const playlist = getPlaylist(id)
  if (!playlist) throw new Error(`Playlist ${id} not found`)
  if (playlist.items.length === 0) throw new Error('Playlist has no wallpapers')

  const targets = expandScreen(screen)
  if (targets.length === 0) throw new Error(`Screen ${screen} is not connected`)
  for (const s of players.keys()) {
    if (!getDisplayTargets().includes(s)) stopPlaylist(s)
  }

  const states = targets.map((s) => startOn(s, playlist))
  persist()
  emitState()
  return states
}

export async function playItem(playlistId: string, wallpaperId: string, screen?: ScreenTarget): Promise<PlaylistPlaybackState[]> {
  const playlist = getPlaylist(playlistId)
  if (!playlist) throw new Error(`Playlist ${playlistId} not found`)
  if (!findItem(playlist, wallpaperId)) throw new Error(`Wallpaper ${wallpaperId} is not in this playlist`)

  // without a screen, play it wherever this playlist is already playing, or on every screen
  let targets = screen === undefined
    ? [...players.values()].filter((p) => p.state.playlistId === playlistId).map((p) => p.state.screen)
    : expandScreen(screen)
  if (targets.length === 0) targets = expandScreen()

  for (const target of targets) {
    const player = playerFor(target)
    clearTimer(player)
    if (player.state.playlistId !== playlistId) {
      player.state = { ...idleState(target), playlistId: playlist.id, isPlaying: true, order: buildOrder(playlist) }
      player.lastShown = null
      player.suspended = false
      player.applying = false
      player.applyId++
    }
    holdClock(player, playlist)
    let index = player.state.order.indexOf(wallpaperId)
    if (index === -1) {
      player.state.order = buildOrder(playlist)
      index = player.state.order.indexOf(wallpaperId)
    }
    player.state.currentIndex = index
    player.state.isPlaying = true
    player.suspended = false

    await showCurrent(player, playlist, wallpaperId)
  }
  return getPlaybackStates()
}

export function playlistEdited(id: string): void {
  const playlist = getPlaylist(id)
  if (!playlist) return
  for (const player of players.values()) {
    if (player.state.playlistId !== id || !player.state.isPlaying || player.applying) continue
    if (player.timer && player.scheduledMode === (playlist.settings.mode ?? 'timer')) continue
    scheduleNext(player, playlist)
  }
}

export function stopPlaylist(screen?: ScreenTarget): PlaylistPlaybackState[] {
  const stopped: ScreenTarget[] = []

  for (const player of selectPlayers(screen)) {
    clearTimer(player)
    // an apply still running must not arm the timer of a player that is gone
    player.state.isPlaying = false
    players.delete(player.state.screen)
    stopped.push(player.state.screen)
  }
  persist([...stopped, ...savedScreens(screen)])
  emitState()
  return getPlaybackStates()
}

function pause(screen: ScreenTarget | undefined, forget: readonly ScreenTarget[]): void {
  for (const player of selectPlayers(screen)) {
    if (!player.state.playlistId) continue
    clearTimer(player)
    player.state.isPlaying = false
    player.suspended = false
  }
  persist(forget)
  emitState()
}

export function pausePlaylist(screen?: ScreenTarget): PlaylistPlaybackState[] {
  pause(screen, [])
  return getPlaybackStates()
}

export function releasePlaylistScreen(screen: ScreenTarget): void {
  pause(screen, savedScreens(screen))
}

export function suspendPlaylist(screen: ScreenTarget): () => void {
  const player = players.get(screen)
  if (!player?.state.isPlaying) return () => {}

  clearTimer(player)
  player.state.isPlaying = false
  player.suspended = true
  emitState()

  return () => {
    const playlist = player.state.playlistId ? getPlaylist(player.state.playlistId) : null
    if (!player.suspended || players.get(screen) !== player || !playlist) return
    resumePlayer(player, playlist)
    emitState()
  }
}

function resumePlayer(player: Player, playlist: Playlist): void {
  player.suspended = false
  player.state.isPlaying = true

  if ((!owns(player) || engineLost(player)) && !player.applying) {
    clearTimer(player)
    const mode = clockMode(playlist)
    const clock = mode ? clockIndex(playlist, mode) : null
    if (clock !== null) {
      player.state.order = buildOrder(playlist)
      player.state.currentIndex = clock
    }
    void showCurrent(player, playlist, undefined, (shown) => {
      if (clock !== null) noteClockApply(player, playlist, clock, shown)
    })
  } else {
    scheduleNext(player, playlist)
  }
}

export function resumePlaylist(screen?: ScreenTarget): PlaylistPlaybackState[] {
  for (const player of selectPlayers(screen)) {
    const playlist = player.state.playlistId ? getPlaylist(player.state.playlistId) : null
    if (playlist) resumePlayer(player, playlist)
  }
  persist()
  emitState()
  return getPlaybackStates()
}

export async function nextItem(screen?: ScreenTarget): Promise<PlaylistPlaybackState[]> {
  for (const player of selectPlayers(screen)) {
    if (!player.state.playlistId || player.applying) continue

    const playlist = getPlaylist(player.state.playlistId)
    if (playlist && player.lastShown === null) await showCurrent(player, playlist)
    else await advance(player)
  }
  return getPlaybackStates()
}

export async function previousItem(screen?: ScreenTarget): Promise<PlaylistPlaybackState[]> {
  for (const player of selectPlayers(screen)) {
    if (!player.state.playlistId || player.applying) continue
    const playlist = getPlaylist(player.state.playlistId)
    if (!playlist || playlist.items.length === 0) continue

    const { order } = player.state
    const inRotation = rotationFilter(playlist, order)
    for (let step = 0; player.lastShown !== null && step < order.length; step++) {
      player.state.currentIndex = (player.state.currentIndex - 1 + order.length) % order.length
      if (inRotation(order[player.state.currentIndex])) break
    }

    await showCurrent(player, playlist, undefined, () => holdClock(player, playlist))
  }
  return getPlaybackStates()
}

export function getPlaybackState(): PlaylistPlaybackState {
  const states = getPlaybackStates()
  return states.find((s) => s.isPlaying) ?? states[0] ?? idleState(ALL_SCREENS)
}

function activePlaylistScreens(): ScreenTarget[] {
  return [...players.values()].filter((player) => player.state.playlistId && player.state.isPlaying).map((player) => player.state.screen)
}

export function restoreVolume(screen: ScreenTarget, wallpaperId: string): number | undefined {
  const player = players.get(screen) ?? players.get(ALL_SCREENS)
  const playlist = player?.state.playlistId ? getPlaylist(player.state.playlistId) : null
  const item = playlist && player && owns(player) && player.lastShown === wallpaperId ? findItem(playlist, wallpaperId) : undefined

  return playlist && item ? itemVolume(playlist, item) : undefined
}

// with "Don't resume playlists" restore would put the last item back without its volume
export function playlistRestoreSkipScreens(): ScreenTarget[] {
  const targets = getDisplayTargets()
  const playlists = new Map(getAllPlaylists().map((playlist) => [playlist.id, playlist]))
  const saved = Object.entries(savedPlayers())
    .filter(([screen, player]) => (playlists.get(player.playlistId)?.items.length ?? 0) > 0 && targets.includes(screen))
    // a wallpaper put on the screen by hand since is not the playlist's to hold back
    .filter(([screen, player]) => player.shownId === undefined || assignedId(screen) === player.shownId)
    .map(([screen]) => screen)

  return playlistSkipScreens(getSkipPlaylistResume(), saved, activePlaylistScreens())
}

export function initPlaylistPlayer(): boolean {
  setBusyWallpaperSource('playlist', () =>
    [...players.values()].flatMap((p) => [p.state.currentItemId, p.applying ? p.state.order[p.state.currentIndex] : null]).filter((id): id is string => !!id)
  )
  registerDisplayCollaborators({
    volumeSource: restoreVolume,
    playlistRecovery: (screen) => {
      const player = players.get(screen)
      if (!player?.state.isPlaying || player.applying) return false
      void advance(player)
      return true
    }
  })

  if (!getLweStatus().installed) return false

  let resumed = false
  const targets = getDisplayTargets()
  for (const [screen, saved] of Object.entries(getSkipPlaylistResume() ? {} : savedPlayers())) {
    const playlist = getPlaylist(saved.playlistId)
    if (!playlist || playlist.items.length === 0 || !targets.includes(screen)) continue

    const isConfiguredAutostart = saved.playlistId === getAutostartPlaylistId()
    startOn(screen, playlist, !saved.isPlaying && !isConfiguredAutostart, saved.shownId)
    resumed = true
  }
  persist()
  store.set('activePlaylistId', null)
  emitState()
  return resumed
}

controls.stop = stopPlaylist
controls.startOn = startOn
