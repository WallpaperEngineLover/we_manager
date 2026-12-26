import { isNightItem } from '@shared/dayNight'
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
import { savedPlayers, store, type SavedPlayer } from './playlist-store'
import { buildOrder, clockIndexNow, findItem, itemVolume, logonItem, playlistNight, rotationFilter } from './playlist-order'
import {
  controls,
  playerCovering,
  players,
  assignedId,
  clearTimer,
  setFollowingServer,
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
  onUpcomingItem,
  type Player
} from './playlist-player-state'
import { advance, holdClock, holdsBothLists, noteClockApply, scheduleKind, scheduleNext, showCurrent } from './playlist-run'

export { onPlaybackStateChanged, onUpcomingItem, getPlaybackStates }

function playlistOf(player: Player): Playlist | null {
  return player.state.playlistId ? getPlaylist(player.state.playlistId) : null
}

function showFromClock(player: Player, playlist: Playlist, clock: number | null): void {
  void showCurrent(player, playlist, undefined, (shown) => {
    if (clock !== null) noteClockApply(player, playlist, clock, shown)
  })
}

function startOn(screen: ScreenTarget, playlist: Playlist, resume?: SavedPlayer): PlaylistPlaybackState {
  const paused = !!resume && !resume.isPlaying
  const shownId = resume?.shownId
  const player = playerFor(screen)
  clearTimer(player)
  const up = playlistNight(playlist)
  // a paused player stays on the item it shows, the list that is up now takes over once it plays again
  const kept = paused && shownId && up !== undefined ? findItem(playlist, shownId) : undefined
  const night = kept ? isNightItem(kept) : up
  const order = buildOrder(playlist, night)
  const at = paused && shownId ? order.indexOf(shownId) : -1
  const clock = clockIndexNow(playlist)
  player.night = night
  player.lastShown = at >= 0 ? order[at] : null
  player.hold = paused && resume?.released ? 'released' : null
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
    currentIndex: clock ?? (at >= 0 ? at : playlist.settings.mode === 'logon' && order.length > 1 ? logonItem(playlist, order.length) : 0),
    isPlaying: !paused,
    order
  }
  if (paused) return player.state

  showFromClock(player, playlist, clock)
  return player.state
}

export function startPlaylist(id: string, screen?: ScreenTarget): PlaylistPlaybackState[] {
  const playlist = getPlaylist(id)
  if (!playlist) throw new Error(`Playlist ${id} not found`)
  if (playlist.items.length === 0) throw new Error('Playlist has no wallpapers')

  const connected = getDisplayTargets()
  const targets = expandScreen(screen, connected)
  if (targets.length === 0) throw new Error(`Screen ${screen} is not connected`)
  for (const s of players.keys()) {
    if (!connected.includes(s)) stopPlaylist(s)
  }

  const states = targets.map((s) => startOn(s, playlist))
  persist()
  emitState()
  return states
}

export async function playItem(playlistId: string, wallpaperId: string, screen?: ScreenTarget): Promise<PlaylistPlaybackState[]> {
  const playlist = getPlaylist(playlistId)
  if (!playlist) throw new Error(`Playlist ${playlistId} not found`)
  const item = findItem(playlist, wallpaperId)
  if (!item) throw new Error(`Wallpaper ${wallpaperId} is not in this playlist`)

  // without a screen, play it wherever this playlist is already playing, or on every screen
  let targets = screen === undefined
    ? [...players.values()].filter((p) => p.state.playlistId === playlistId).map((p) => p.state.screen)
    : expandScreen(screen)
  if (targets.length === 0) targets = expandScreen()

  const night = playlistNight(playlist)
  const pickedNight = night === undefined ? undefined : isNightItem(item)
  for (const target of targets) {
    const player = playerFor(target)
    clearTimer(player)
    if (player.state.playlistId !== playlistId) {
      player.state = { ...idleState(target), playlistId }
      player.lastShown = null
      player.applying = false
      player.applyId++
    }
    holdClock(player, playlist)
    player.night = night
    let index = player.state.order.indexOf(wallpaperId)
    if (index === -1 || holdsBothLists(player, playlist)) {
      player.state.order = buildOrder(playlist, pickedNight)
      index = player.state.order.indexOf(wallpaperId)
    }
    player.state.currentIndex = index
    player.state.isPlaying = true
    player.hold = null

    await showCurrent(player, playlist, wallpaperId)
  }
  return getPlaybackStates()
}

/** A LAN client takes its item changes from the server, its own timers stay off */
export function setServerFollowed(on: boolean): void {
  setFollowingServer(on)
  for (const player of players.values()) {
    if (on) clearTimer(player)
    else if (player.state.playlistId) playlistEdited(player.state.playlistId)
  }
}

export function playlistEdited(id: string): void {
  const playlist = getPlaylist(id)
  if (!playlist) return
  for (const player of players.values()) {
    if (player.state.playlistId !== id || !player.state.isPlaying || player.applying) continue
    if (player.timer && player.scheduledMode === scheduleKind(playlist) && !holdsBothLists(player, playlist)) continue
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

function pause(screen: ScreenTarget | undefined, forget: readonly ScreenTarget[], release = false): void {
  for (const player of selectPlayers(screen)) {
    if (!player.state.playlistId) continue
    clearTimer(player)
    player.state.isPlaying = false
    // pausing everything does not give back a screen something else took
    player.hold = release || player.hold === 'released' ? 'released' : null
  }
  persist(forget)
  emitState()
}

export function pausePlaylist(screen?: ScreenTarget): PlaylistPlaybackState[] {
  pause(screen, [])
  return getPlaybackStates()
}

export function releasePlaylistScreen(screen: ScreenTarget): void {
  pause(screen, savedScreens(screen), true)
}

export function suspendPlaylist(screen: ScreenTarget): () => void {
  const player = players.get(screen)
  if (!player?.state.isPlaying) return () => {}

  clearTimer(player)
  player.state.isPlaying = false
  player.hold = 'suspended'
  emitState()

  return () => {
    const playlist = playlistOf(player)
    if (player.hold !== 'suspended' || players.get(screen) !== player || !playlist) return
    resumePlayer(player, playlist)
    emitState()
  }
}

function resumePlayer(player: Player, playlist: Playlist): void {
  player.hold = null
  player.state.isPlaying = true

  if ((!owns(player) || engineLost(player)) && !player.applying) {
    clearTimer(player)
    const clock = clockIndexNow(playlist)
    if (clock !== null) {
      player.state.order = buildOrder(playlist)
      player.state.currentIndex = clock
    }
    showFromClock(player, playlist, clock)
  } else {
    scheduleNext(player, playlist)
  }
}

function resumeAll(selected: Player[]): PlaylistPlaybackState[] {
  for (const player of selected) {
    const playlist = playlistOf(player)
    if (playlist) resumePlayer(player, playlist)
  }
  persist()
  emitState()
  return getPlaybackStates()
}

export function resumePlaylist(screen?: ScreenTarget): PlaylistPlaybackState[] {
  return resumeAll(keptPlayers(screen))
}

/** Lets a playlist that is up go on where it is paused, false when it is not up */
export function continuePlaylist(id: string): boolean {
  const up = [...players.values()].filter((player) => player.state.playlistId === id)
  const paused = notReleased(up).filter((player) => !player.state.isPlaying)
  if (paused.length > 0) resumeAll(paused)
  return up.length > 0
}

export function togglePlayback(): PlaylistPlaybackState[] {
  if (getPlaybackState().isPlaying) return pausePlaylist()
  return resumeAll(keptPlayers())
}

// a screen something else took keeps it, unless that leaves nothing to act on
function notReleased(all: Player[]): Player[] {
  const kept = all.filter((player) => player.hold !== 'released' && player.state.playlistId)
  return kept.length > 0 ? kept : all
}

function keptPlayers(screen?: ScreenTarget): Player[] {
  const all = selectPlayers(screen)
  return screen === undefined ? notReleased(all) : all
}

// showing one of its items gives a released screen back to the playlist
function takeBack(player: Player): void {
  if (player.hold === 'released') player.hold = null
}

export async function nextItem(screen?: ScreenTarget): Promise<PlaylistPlaybackState[]> {
  for (const player of keptPlayers(screen)) {
    if (!player.state.playlistId || player.applying) continue

    const playlist = getPlaylist(player.state.playlistId)
    takeBack(player)
    if (playlist && player.lastShown === null) await showCurrent(player, playlist)
    else await advance(player)
  }
  return getPlaybackStates()
}

export async function previousItem(screen?: ScreenTarget): Promise<PlaylistPlaybackState[]> {
  for (const player of keptPlayers(screen)) {
    if (!player.state.playlistId || player.applying) continue
    const playlist = getPlaylist(player.state.playlistId)
    if (!playlist || playlist.items.length === 0) continue
    takeBack(player)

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
  const player = playerCovering(screen)
  const playlist = player ? playlistOf(player) : null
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
    startOn(screen, playlist, { ...saved, isPlaying: saved.isPlaying || isConfiguredAutostart })
    resumed = true
  }
  persist()
  store.set('activePlaylistId', null)
  emitState()
  return resumed
}

controls.stop = stopPlaylist
controls.startOn = startOn
