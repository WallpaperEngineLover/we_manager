import type { Playlist, ScreenTarget, WallpaperMeta } from '@shared/types'
import type { ScheduledMode } from '@shared/playlistSchedule'
import { trimmedVideoLength, videoSegmentsOf } from '@shared/videoTrim'
import { needsFreshLaunch } from '@shared/compat'
import { getPlaylist } from './playlist.service'
import { getWallpaper, updateWallpaper } from './library.service'
import { showWallpaper } from './display.service'
import { ALL_SCREENS } from './lwe-args'
import { isAnimatedWallpaper } from './wallpaper.service'
import { prepareLweWallpaper } from './lwe-hotswap'
import {
  anyPlayableIn,
  buildOrder,
  clockIndex,
  clockMode,
  findItem,
  itemVolume,
  known,
  rotationFilter,
  wallpaperAt,
  wasPlayable
} from './playlist-order'
import { findWallpaperVideoFile, getVideoDurationSec } from '../utils/video'
import {
  controls,
  players,
  assignedId,
  clearTimer,
  emitUpcoming,
  isFollowingServer,
  emitState,
  owns,
  savePlayers,
  type Player
} from './playlist-player-state'

async function showItem(player: Player, playlist: Playlist, wallpaper: WallpaperMeta): Promise<boolean> {
  try {
    await showWallpaper(wallpaper, player.state.screen, {
      volume: itemVolume(playlist, findItem(playlist, wallpaper.id)),
      transition: playlist.settings.transition,
      transitionDuration: playlist.settings.transitionDuration,
      dependencyPrompt: 'once'
    })
    return true
  } catch (err) {
    console.error('[PlaylistPlayer] Failed to apply wallpaper:', err)
    return false
  }
}

function markShown(player: Player, wallpaper: WallpaperMeta): void {
  updateWallpaper(wallpaper.id, {
    appliedCount: (wallpaper.appliedCount ?? 0) + 1,
    lastAppliedAt: Date.now()
  })
  player.state.currentItemId = wallpaper.id
  player.lastShown = wallpaper.id
}

/** Which items of this order the player shows in turn: in rotation, and known to play when any one is */
function eligibleItems(playlist: Playlist, order: string[]): (id: string) => boolean {
  const inRotation = rotationFilter(playlist, order)
  const anyPlayable = anyPlayableIn(order, inRotation)
  return (id) => inRotation(id) && (!anyPlayable || known(id))
}

/**
 * Skips crashing items and non-favorites while something else is left. `picked` always plays.
 * `only` is an index to try on its own: when it fails nothing else is shown and the position stays
 */
export async function applyCurrent(player: Player, playlist: Playlist, mine: number, { picked, only }: { picked?: string; only?: number } = {}): Promise<boolean> {
  const { state } = player
  const count = state.order.length
  const from = state.currentIndex
  if (only !== undefined) state.currentIndex = only
  const eligible = eligibleItems(playlist, state.order)

  const stale = (): boolean => player.state !== state || players.get(state.screen) !== player || player.applyId !== mine

  player.applying = true
  try {
    for (let tries = 0; tries < (only === undefined ? count : 1); tries++, state.currentIndex = (state.currentIndex + 1) % count) {
      if (stale()) return false
      const wallpaper = getWallpaper(state.order[state.currentIndex])
      if (!wallpaper) continue
      if (wallpaper.id !== picked && !eligible(wallpaper.id)) continue

      const shown = await showItem(player, playlist, wallpaper)
      // stepping on after a failure would move the position of whatever overtook this apply
      if (stale()) return false
      if (!shown) continue
      // a launch that something newer overtook is not what the screen shows
      if (assignedId(state.screen) === wallpaper.id) {
        markShown(player, wallpaper)
        return true
      }
      if (only !== undefined) state.currentIndex = from
      return false
    }
    // a newer apply set the position it needs, only this one's own step is undone
    if (only !== undefined && !stale()) state.currentIndex = from
    return false
  } finally {
    if (player.applyId === mine) player.applying = false
  }
}

export async function showCurrent(player: Player, playlist: Playlist, picked?: string, applied?: (shown: boolean) => void): Promise<void> {
  const state = player.state
  const mine = ++player.applyId
  const shown = await applyCurrent(player, playlist, mine, { picked })
  // a newer apply on this player decides what is shown and arms the timer
  if (player.state !== state || player.applyId !== mine) return
  applied?.(shown)
  scheduleNext(player, playlist)
  savePlayers()
  emitState()
}

// a longer delay overflows and fires at once
const MAX_TIMER_MS = 2 ** 31 - 1

// covers engine startup/hotswap time
const VIDEO_END_GRACE_SEC = 2

async function getVideoLengthSec(wallpaperId: string): Promise<number | undefined> {
  const wallpaper = getWallpaper(wallpaperId)
  if (wallpaper?.type !== 'video' || !wallpaper.localPath) return undefined
  const videoFile = findWallpaperVideoFile(wallpaper.localPath, wallpaper.file)
  const duration = videoFile ? await getVideoDurationSec(videoFile) : undefined
  return duration === undefined ? undefined : trimmedVideoLength(duration, videoSegmentsOf(wallpaper))
}

/** The order advance() starts the next round with: drawn once, so a look ahead and the round itself agree */
function nextRound(player: Player, playlist: Playlist): string[] {
  const kept = player.nextOrder
  if (kept?.playlistId === playlist.id && kept.updatedAt === playlist.updatedAt) return kept.order
  const order = buildOrder(playlist)
  player.nextOrder = { playlistId: playlist.id, updatedAt: playlist.updatedAt, order }
  return order
}

// what advance() shows next: the first item applyCurrent would not skip, past the end in the next round's order
function upcomingItemId(player: Player, playlist: Playlist): string | undefined {
  const { order, currentIndex } = player.state
  const last = currentIndex + 1 >= order.length
  const ahead = last ? nextRound(player, playlist) : order.slice(currentIndex + 1)
  const eligible = eligibleItems(playlist, last ? ahead : order)
  return ahead.find((id) => getWallpaper(id) !== null && eligible(id))
}

export function prepareItem(wallpaperId: string, screens?: ScreenTarget[]): void {
  const wallpaper = getWallpaper(wallpaperId)
  if (!wallpaper?.localPath || !isAnimatedWallpaper(wallpaper)) return
  // these always get a fresh engine, a build made ahead in the current one would be thrown away
  if (wallpaper.customArgs?.trim() || needsFreshLaunch(wallpaper.compat)) return
  prepareLweWallpaper(wallpaper.localPath, screens).catch((error: unknown) => console.warn('[Playlist] could not prepare the next item:', error))
}

// only the screens this playlist still plays on, a screen the user put something else on keeps its engine idle
export function prepareFollowedItem(playlistId: string, wallpaperId: string): void {
  const screens = [...players.values()]
    .filter((p) => p.state.playlistId === playlistId && p.state.isPlaying && p.hold !== 'released')
    .map((p) => p.state.screen)
  if (screens.length === 0) return
  prepareItem(wallpaperId, screens.includes(ALL_SCREENS) ? undefined : screens)
}

// the next item is known as soon as this one shows: its engine build goes ahead of the switch (and LAN clients hear of it)
function noteUpcoming(player: Player, playlist: Playlist): void {
  const { order, screen } = player.state
  if (order.length < 2) return
  const itemId = upcomingItemId(player, playlist)
  if (!itemId) return
  emitUpcoming({ screen, itemId })
  prepareItem(itemId, screen === ALL_SCREENS ? undefined : [screen])
}

export function scheduleNext(player: Player, stale: Playlist): void {
  clearTimer(player)
  if (!player.state.isPlaying || isFollowingServer()) return
  const playlist = getPlaylist(stale.id) ?? stale
  player.scheduledMode = playlist.settings.mode ?? 'timer'

  const mode = clockMode(playlist)
  if (mode) {
    player.timer = setTimeout(() => {
      void followClock(player, playlist, mode)
    }, CLOCK_CHECK_MS)
    return
  }
  // a logon playlist stays on its item until the next session
  if (playlist.settings.mode === 'logon' && playlist.items.length > 1) return
  if (playlist.items.length <= 1 && playlist.settings.mode && playlist.settings.mode !== 'timer') return

  const wallpaperId = player.state.order[player.state.currentIndex]
  const item = wallpaperId ? findItem(playlist, wallpaperId) : undefined
  const durationSec = item?.durationSec ?? playlist.settings.defaultDurationSec
  const token = player.scheduleToken

  const arm = (sec: number): void => {
    player.timer = setTimeout(() => {
      void advance(player)
    }, Math.min(sec * 1000, MAX_TIMER_MS))
    noteUpcoming(player, playlist)
  }

  if (!playlist.settings.finishVideos || !wallpaperId) {
    arm(durationSec)
    return
  }

  void getVideoLengthSec(wallpaperId).then((videoSec) => {
    if (token !== player.scheduleToken) return
    if (videoSec !== undefined && videoSec > durationSec) {
      arm(videoSec + VIDEO_END_GRACE_SEC)
    } else {
      arm(durationSec)
    }
  })
}

const CLOCK_CHECK_MS = 5000
const CLOCK_RETRY_MS = 60_000

async function followClock(player: Player, playlist: Playlist, mode: ScheduledMode): Promise<void> {
  if (players.get(player.state.screen) !== player || !player.state.isPlaying) return
  const current = getPlaylist(playlist.id)
  if (!current) {
    controls.stop(player.state.screen)
    return
  }
  if (clockMode(current) !== mode) {
    controls.startOn(player.state.screen, current)
    return
  }

  const target = clockIndex(current, mode)
  const targetWallpaper = wallpaperAt(current, target)
  if ((target !== player.clockItem || targetWallpaper !== player.clockWallpaper) && !player.applying && Date.now() >= player.clockRetryAt) {
    const token = player.scheduleToken
    if (player.clockFellBack !== targetWallpaper) player.clockFellBack = null
    // the clock's slot, not the first place the wallpaper has in the order: it may be in two slots
    const retryIndex = player.state.order[target] === targetWallpaper ? target : player.state.order.indexOf(targetWallpaper ?? '')
    const only = player.clockFellBack === null || retryIndex === -1 ? undefined : retryIndex
    if (only === undefined) {
      player.state.order = buildOrder(current)
      player.state.currentIndex = target
    }
    const mine = ++player.applyId
    const shown = await applyCurrent(player, current, mine, { only })
    // a newer apply on this player decides what is shown, a pause only keeps the timer from being armed
    if (players.get(player.state.screen) !== player || player.applyId !== mine) return
    noteClockApply(player, current, target, shown, only !== undefined)
    const changed = only === undefined || shown
    if (changed) {
      savePlayers()
      emitState()
    }
    if (token !== player.scheduleToken) return
  }
  scheduleNext(player, current)
}

function standsIn(player: Player, playlist: Playlist, wanted: string | null, shown: boolean): boolean {
  return shown && wanted !== null && player.state.currentItemId !== wanted && wasPlayable(playlist, player.state.order, wanted)
}

/**
 * Only a shown item counts as the clock's position. One that did not launch is tried again after a while, on its
 * own while something stands in for it (`retried`: this apply was such a try)
 */
export function noteClockApply(player: Player, playlist: Playlist, target: number, shown: boolean, retried = false): void {
  const wanted = wallpaperAt(playlist, target)
  const standIn = standsIn(player, playlist, wanted, shown)
  const heldByStandIn = retried && owns(player)
  const skipped = heldByStandIn && wanted !== null && !wasPlayable(playlist, player.state.order, wanted)

  if ((shown && !standIn) || skipped) {
    player.clockItem = target
    player.clockWallpaper = wanted
    player.clockFellBack = null
    return
  }
  player.clockItem = null
  player.clockWallpaper = null
  player.clockRetryAt = Date.now() + CLOCK_RETRY_MS
  player.clockFellBack = standIn || heldByStandIn ? wanted : null
}

/** A manual pick holds until the clock moves on from where it is now */
export function holdClock(player: Player, playlist: Playlist): void {
  const mode = clockMode(playlist)
  player.clockItem = mode ? clockIndex(playlist, mode) : null
  player.clockWallpaper = player.clockItem === null ? null : wallpaperAt(playlist, player.clockItem)
  player.clockFellBack = null
}

export async function advance(player: Player): Promise<void> {
  if (!player.state.playlistId || player.applying || players.get(player.state.screen) !== player) return
  const playlist = getPlaylist(player.state.playlistId)
  if (!playlist || playlist.items.length === 0) {
    controls.stop(player.state.screen)
    return
  }

  player.state.currentIndex++
  if (player.state.currentIndex >= player.state.order.length) {
    player.state.order = nextRound(player, playlist)
    player.state.currentIndex = 0
    player.nextOrder = null
  }

  await showCurrent(player, playlist, undefined, () => holdClock(player, playlist))
}
