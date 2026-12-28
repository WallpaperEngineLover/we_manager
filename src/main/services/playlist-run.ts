import type { Playlist, ScreenTarget, WallpaperMeta } from '@shared/types'
import type { ScheduledMode } from '@shared/playlistSchedule'
import { activeDayNight, dayNightItems, isNightItem } from '@shared/dayNight'
import { trimmedVideoLength, videoSegmentsOf } from '@shared/videoTrim'
import { getPlaylist } from './playlist.service'
import { countApplied, getWallpaper } from './library.service'
import { showWallpaper } from './display.service'
import { ALL_SCREENS } from './lwe-args'
import { isAnimatedWallpaper, lweOptionsFor } from './wallpaper.service'
import { prepareLweWallpaper } from './lwe-hotswap'
import { EngineStartError } from './lwe-errors'
import { playedMs } from './lwe-instances'
import {
  anyPlayableIn,
  available,
  buildOrder,
  clockIndex,
  clockIndexNow,
  clockMode,
  findItem,
  fixedOrder,
  playlistNight,
  itemVolume,
  known,
  rotationFilter,
  wallpaperAt,
  wasPlayable
} from './playlist-order'
import { refreshDesktopTheme } from '../utils/platform'
import { wallpaperVideoDuration } from '../utils/video'
import {
  controls,
  players,
  assignedId,
  clearTimer,
  emitItemShowing,
  emitUpcoming,
  engineLost,
  isFollowingServer,
  emitState,
  owns,
  savePlayers,
  type Player
} from './playlist-player-state'

function transitionOf({ settings }: Playlist): Pick<Playlist['settings'], 'transition' | 'transitionDuration'> {
  return { transition: settings.transition, transitionDuration: settings.transitionDuration }
}

async function showItem(player: Player, playlist: Playlist, wallpaper: WallpaperMeta): Promise<boolean> {
  player.engineBroken = false
  try {
    await showWallpaper(wallpaper, player.state.screen, {
      volume: itemVolume(playlist, findItem(playlist, wallpaper.id)),
      ...transitionOf(playlist),
      dependencyPrompt: 'once'
    })
    return true
  } catch (err) {
    console.error('[PlaylistPlayer] Failed to apply wallpaper:', err)
    player.engineBroken = err instanceof EngineStartError
    return false
  }
}

function markShown(player: Player, wallpaper: WallpaperMeta): void {
  countApplied(wallpaper.id)
  player.state.currentItemId = wallpaper.id
  player.lastShown = wallpaper.id
}

// the order is drawn for a whole round, what was taken out of the playlist since is in there too
function eligibleItems(playlist: Playlist, order: string[]): (id: string) => boolean {
  const listed = new Set(playlist.items.map((item) => item.wallpaperId))
  const left = order.filter((id) => listed.has(id))
  const inRotation = rotationFilter(playlist, left)
  const anyPlayable = anyPlayableIn(left, inRotation)
  return (id) => listed.has(id) && inRotation(id) && (!anyPlayable || known(id))
}

export function showableItems(playlist: Playlist, order: string[]): (id: string) => boolean {
  const eligible = eligibleItems(playlist, order)
  return (id) => eligible(id) && available(id)
}

/**
 * Skips crashing items and non-favorites while something else is left, and always what is on a missing drive. `picked`
 * plays in spite of the first two.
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
      if (!wallpaper || !available(wallpaper.id)) continue
      if (wallpaper.id !== picked && !eligible(wallpaper.id)) continue

      player.showingId = wallpaper.id
      emitItemShowing()
      const shown = await showItem(player, playlist, wallpaper)
      // stepping on after a failure would move the position of whatever overtook this apply
      if (stale()) return false
      // the next item could not start it either
      if (player.engineBroken) break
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

async function getVideoLengthSec(wallpaperId: string): Promise<number | undefined> {
  const wallpaper = getWallpaper(wallpaperId)
  if (wallpaper?.type !== 'video' || !wallpaper.localPath) return undefined
  const duration = await wallpaperVideoDuration(wallpaper.localPath, wallpaper.file)
  return duration === undefined ? undefined : trimmedVideoLength(duration, videoSegmentsOf(wallpaper)) / (wallpaper.playbackSpeed ?? 1)
}

/** The order advance() starts the next round with: drawn once, so a look ahead and the round itself agree */
function nextRound(player: Player, playlist: Playlist): string[] {
  const kept = player.nextOrder
  const night = playlistNight(playlist)
  if (kept?.playlistId === playlist.id && kept.updatedAt === playlist.updatedAt && kept.night === night) return kept.order
  const order = buildOrder(playlist, night)
  // what is up already would only start over
  if (playlist.settings.randomize && !fixedOrder(playlist) && order[0] === player.lastShown) order.push(...order.splice(0, 1))
  player.nextOrder = { playlistId: playlist.id, updatedAt: playlist.updatedAt, night, order }
  return order
}

// what advance() shows next: the first item applyCurrent would not skip, past the end in the next round's order
function upcomingItemId(player: Player, playlist: Playlist): string | undefined {
  const { order, currentIndex } = player.state
  const last = currentIndex + 1 >= order.length
  const ahead = last ? nextRound(player, playlist) : order.slice(currentIndex + 1)
  return ahead.find(showableItems(playlist, last ? ahead : order))
}

function prepareItem(wallpaperId: string, screens: ScreenTarget[], playlist: Playlist): void {
  const wallpaper = getWallpaper(wallpaperId)
  if (!wallpaper?.localPath || !isAnimatedWallpaper(wallpaper) || !available(wallpaperId)) return
  prepareLweWallpaper(wallpaper.localPath, screens.includes(ALL_SCREENS) ? undefined : screens, () => lweOptionsFor(wallpaper, transitionOf(playlist)))
    .catch((error: unknown) => console.warn('[Playlist] could not prepare the next item:', error))
}

// only the screens this playlist still plays on, a screen the user put something else on keeps its engine idle
export function prepareFollowedItem(playlistId: string, wallpaperId: string): void {
  const screens = [...players.values()]
    .filter((p) => p.state.playlistId === playlistId && p.state.isPlaying && p.hold !== 'released')
    .map((p) => p.state.screen)
  const playlist = getPlaylist(playlistId)
  if (!playlist || screens.length === 0) return
  prepareItem(wallpaperId, screens, playlist)
}

// the next item is known as soon as this one shows: its engine build goes ahead of the switch (and LAN clients hear of it)
function noteUpcoming(player: Player, playlist: Playlist): void {
  const { order, screen } = player.state
  if (order.length < 2) return
  const itemId = upcomingItemId(player, playlist)
  if (!itemId) return
  emitUpcoming({ screen, itemId })
  prepareItem(itemId, [screen], playlist)
}

// an item marked while the playlist plays changes lists, the order drawn before still has both
export function holdsBothLists(player: Player, playlist: Playlist): boolean {
  if (!activeDayNight(playlist.settings)) return false
  const order = new Set(player.state.order)
  return new Set(playlist.items.filter((item) => order.has(item.wallpaperId)).map(isNightItem)).size > 1
}

// switched on or marked while playing: an item of the list that is up stays, any other one goes at the next look
function joinDayNight(player: Player, playlist: Playlist, night: boolean): void {
  const order = buildOrder(playlist, night)
  const at = order.indexOf(player.state.order[player.state.currentIndex])
  player.night = at === -1 ? undefined : night
  if (at === -1) return
  player.state.order = order
  player.state.currentIndex = at
}

// Wallpaper Engine 2.9 looks again whenever the local minute changes and starts the other list at its first item
function watchDayNight(player: Player, playlist: Playlist): void {
  const night = playlistNight(playlist)
  if (night === undefined) {
    player.night = undefined
    return
  }
  if (player.night === undefined || holdsBothLists(player, playlist)) joinDayNight(player, playlist, night)
  const nextMinute = 60_000 - (Date.now() % 60_000) + 50
  player.dayNightTimer = setTimeout(() => {
    void followDayNight(player, playlist.id)
  }, nextMinute)
}

async function followDayNight(player: Player, playlistId: string): Promise<void> {
  const settings = getPlaylist(playlistId)?.settings
  if (settings && activeDayNight(settings)?.source === 'theme') {
    const token = player.scheduleToken
    await refreshDesktopTheme()
    // whatever rescheduled the player meanwhile has its own look at the clock running
    if (token !== player.scheduleToken) return
  }
  if (players.get(player.state.screen) !== player || !player.state.isPlaying || isFollowingServer()) return
  const current = getPlaylist(playlistId)
  if (!current || player.state.playlistId !== playlistId) return
  const night = playlistNight(current)
  if (night !== undefined && night !== player.night && !player.applying) {
    const startsOver = player.night === undefined || current.items.some((item) => isNightItem(item) === night)
    player.night = night
    if (startsOver) {
      player.state.order = buildOrder(current, night)
      player.state.currentIndex = 0
      await showCurrent(player, current)
      return
    }
  }
  watchDayNight(player, current)
}

function listUp(playlist: Playlist): string[] {
  const night = playlistNight(playlist)
  return (night === undefined ? playlist.items : dayNightItems(playlist.items, night)).map((item) => item.wallpaperId)
}

// Wallpaper Engine leaves a list of one item looping, loading it again would only restart it. The same goes for the only
// one left to show, when the others crash or are no favorites
function onlyItemUp(player: Player, playlist: Playlist, wallpaperId: string | undefined): boolean {
  if (!wallpaperId || !owns(player) || player.lastShown !== wallpaperId) return false
  const list = listUp(playlist)
  const eligible = eligibleItems(playlist, list)
  return eligible(wallpaperId) && !list.some((id) => id !== wallpaperId && eligible(id) && available(id))
}

/** False when going on after a crash could only launch the same wallpaper again, or others that are known to crash */
export function otherItemLeft(playlist: Playlist, crashedId: string): boolean {
  const list = listUp(playlist)
  return anyPlayableIn(list.filter((id) => id !== crashedId), rotationFilter(playlist, list))
}

// an engine that ends without a crash (killed, or one of an earlier run) is reported to nobody, and no other item follows
function watchOnlyItem(player: Player, playlist: Playlist, sec: number): void {
  // no kind of schedule: any edit of the playlist is looked at anew
  player.scheduledMode = null
  player.timer = setTimeout(() => {
    if (owns(player) && !engineLost(player)) scheduleNext(player, playlist)
    else void advance(player)
  }, Math.min(sec * 1000, MAX_TIMER_MS))
}

export function scheduleKind(playlist: Playlist): string {
  const mode = playlist.settings.mode ?? 'timer'
  return [mode, activeDayNight(playlist.settings) && 'by day and night', playlist.settings.finishVideos && 'finishing videos'].filter(Boolean).join(' ')
}

const VIDEO_END_SLACK_MS = 100

/** Like Wallpaper Engine a video plays to its end once and the duration does not count, one already looping ends its round */
function waitForVideoEnd(player: Player, wallpaperId: string, lengthMs: number): void {
  const armedAt = Date.now()
  const localPath = getWallpaper(wallpaperId)?.localPath
  const played = (): number => (localPath ? playedMs(localPath, player.state.screen) : null) ?? Date.now() - armedAt
  let last = played()
  let end = (Math.floor(last / lengthMs) + 1) * lengthMs

  const wait = (): void => {
    player.timer = setTimeout(() => {
      const now = played()
      // an engine that was started again plays it from the start
      if (now < last) end = lengthMs
      last = now
      // a paused or slowly loading video is not there yet
      if (end - now > VIDEO_END_SLACK_MS) wait()
      else void advance(player)
    }, Math.min(Math.max(end - last, VIDEO_END_SLACK_MS), MAX_TIMER_MS))
  }
  wait()
}

function durationOf(playlist: Playlist, wallpaperId: string | undefined): number {
  return (wallpaperId ? findItem(playlist, wallpaperId)?.durationSec : undefined) ?? playlist.settings.defaultDurationSec
}

export function durationChanged({ armedSec, state }: Player, playlist: Playlist): boolean {
  return armedSec !== null && armedSec !== durationOf(playlist, state.order[state.currentIndex])
}

const MISSING_RETRY_MS = 60_000

export function scheduleNext(player: Player, stale: Playlist, atLeastSec = 1): void {
  clearTimer(player)
  player.armedSec = null
  if (!player.state.isPlaying || isFollowingServer()) return
  const playlist = getPlaylist(stale.id) ?? stale
  player.scheduledMode = scheduleKind(playlist)
  watchDayNight(player, playlist)

  const mode = clockMode(playlist)
  if (mode) {
    player.timer = setTimeout(() => {
      void followClock(player, playlist, mode)
    }, CLOCK_CHECK_MS)
    return
  }
  // the drive they are all on may be mounted later than the login
  if (player.engineBroken || (playlist.items.length > 0 && !playlist.items.some((item) => available(item.wallpaperId)))) {
    player.timer = setTimeout(() => { void showCurrent(player, getPlaylist(playlist.id) ?? playlist) }, MISSING_RETRY_MS)
    return
  }
  // a logon playlist stays on its item until the next session
  if (playlist.settings.mode === 'logon' && playlist.items.length > 1) return
  if (playlist.items.length <= 1 && playlist.settings.mode && playlist.settings.mode !== 'timer') return

  const wallpaperId = player.state.order[player.state.currentIndex]
  const itemSec = durationOf(playlist, wallpaperId)
  const durationSec = Math.max(atLeastSec, itemSec)
  if (onlyItemUp(player, playlist, wallpaperId)) {
    watchOnlyItem(player, playlist, durationSec)
    return
  }
  const token = player.scheduleToken

  const arm = (sec: number): void => {
    player.armedSec = itemSec
    player.timer = setTimeout(() => {
      void advance(player)
    }, Math.min(sec * 1000, MAX_TIMER_MS))
    noteUpcoming(player, playlist)
  }

  if (!playlist.settings.finishVideos || !wallpaperId || (player.state.order.length < 2 && !owns(player))) {
    arm(durationSec)
    return
  }

  void getVideoLengthSec(wallpaperId).then((videoSec) => {
    if (token !== player.scheduleToken) return
    if (videoSec) {
      waitForVideoEnd(player, wallpaperId, videoSec * 1000)
      noteUpcoming(player, playlist)
    } else arm(durationSec)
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
  player.clockItem = clockIndexNow(playlist)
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
  if (player.state.currentIndex >= player.state.order.length || !player.state.order.some((id) => findItem(playlist, id))) {
    player.state.order = nextRound(player, playlist)
    player.state.currentIndex = 0
    // this round is already the list that is up, the look at the clock must not start it again
    player.night = player.nextOrder?.night
    player.nextOrder = null
  }

  await showCurrent(player, playlist, undefined, () => holdClock(player, playlist))
}
