import * as fs from 'fs'
import type { ScreenTarget } from '@shared/types'
import { getPauseWallpaperWithPlaylist } from './config.service'
import { ALL_SCREENS } from './lwe-args'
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

const keptPlaying = new Set<{ screen: ScreenTarget }>()

function heldByPausedPlaylist(screen: ScreenTarget): boolean {
  const player = playerCovering(screen)
  if (!player?.state.playlistId || player.state.isPlaying) return false
  return !player.hold && owns(player)
}

function pauseWanted(inst: LweInstance, enabled: boolean): boolean {
  if (!enabled) return false
  const screens = coveredScreens(inst)
  if ([...keptPlaying].some(({ screen }) => screen === ALL_SCREENS || screens.includes(screen))) return false
  return screens.every(heldByPausedPlaylist)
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
