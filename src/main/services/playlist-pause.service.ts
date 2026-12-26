import * as fs from 'fs'
import type { ScreenTarget } from '@shared/types'
import { getPauseWallpaperWithPlaylist } from './config.service'
import { ALL_SCREENS } from './lwe-args'
import { supports } from './lwe-features'
import {
  type LweInstance,
  controlFileReachable,
  coveredScreens,
  isListening,
  liveInstances,
  onLweLaunched,
  persistInstances,
  signalEngine
} from './lwe-instances'
import { onPlaybackStateChanged, owns, playerCovering } from './playlist-player-state'

let allPaused = false

const keptPlaying = new Set<{ screen: ScreenTarget }>()

function heldByPausedPlaylist(screen: ScreenTarget): boolean {
  const player = playerCovering(screen)
  if (!player?.state.playlistId || player.state.isPlaying) return false
  return !player.hold && owns(player)
}

function pauseWanted(inst: LweInstance, enabled: boolean): boolean {
  if (!enabled && !allPaused) return false
  const screens = coveredScreens(inst)
  if ([...keptPlaying].some(({ screen }) => screen === ALL_SCREENS || screens.includes(screen))) return false
  return allPaused || screens.every(heldByPausedPlaylist)
}

function notePause(inst: LweInstance, paused: boolean): void {
  const now = Date.now()
  if (!paused && inst.pausedAt && inst.shownAt) inst.shownAt += now - Math.max(inst.pausedAt, inst.shownAt)
  inst.pausedAt = paused ? now : null
}

// a file of its own, the control file holds one request and a pause written there would replace an unread one
function syncInstance(inst: LweInstance, enabled: boolean): boolean {
  const { pauseFile } = inst
  if (!pauseFile || !controlFileReachable(inst)) return false
  const paused = pauseWanted(inst, enabled)
  if (paused === inst.paused) return false
  try {
    fs.writeFileSync(pauseFile, paused ? 'on\n' : 'off\n')
    // a loading engine reads the file before its first frame, and the signal would kill it
    if (isListening(inst, 'SIGUSR2')) signalEngine(inst, 'SIGUSR2')
    console.log(`[LWE] Pause ${paused ? 'on' : 'off'} sent to ${inst.screen}`)
    inst.paused = paused
    notePause(inst, paused)
    return true
  } catch (err) {
    console.error('[LWE] Pause failed:', err)
    return false
  }
}

export function syncEnginePause(): void {
  // runs on every playback change: the setting is read from disk only when an engine could take a pause
  const engines = liveInstances().filter((inst) => inst.pauseFile)
  if (engines.length === 0) return
  const enabled = getPauseWallpaperWithPlaylist()
  const changed = engines.map((inst) => syncInstance(inst, enabled)).includes(true)
  if (changed) persistInstances()
}

// engines older than --pause-file play on, and then nothing may say that the wallpapers are paused
function canPause(): boolean {
  const engines = liveInstances()
  return engines.length > 0 ? engines.some((inst) => inst.pauseFile) : supports('pauseFile')
}

export function setWallpapersPaused(paused: boolean): void {
  const wanted = paused && canPause()
  if (wanted === allPaused) return
  allPaused = wanted
  syncEnginePause()
}

export function areWallpapersPaused(): boolean {
  return allPaused
}

export function keepPlaying(screen: ScreenTarget): () => void {
  const held = { screen }
  keptPlaying.add(held)
  syncEnginePause()
  return () => {
    keptPlaying.delete(held)
    syncEnginePause()
  }
}

export function initPlaylistPause(): void {
  onPlaybackStateChanged(syncEnginePause)
  onLweLaunched(syncEnginePause)
}
