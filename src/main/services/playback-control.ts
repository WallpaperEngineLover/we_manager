import type { LanCommand, LanPlaybackSnapshot } from '@shared/lanSync'
import type { PlaylistPlaybackState, ScreenTarget } from '@shared/types'
import { emitter } from '../utils/emitter'
import { areWallpapersPaused, setWallpapersPaused } from './playlist-pause.service'
import {
  getPlaybackState,
  getPlaybackStates,
  nextItem,
  pausePlaylist,
  previousItem,
  resumePlaylist,
  togglePlayback
} from './playlist-player.service'

let toServer: ((command: LanCommand) => void) | null = null
let serverPlayback: () => LanPlaybackSnapshot | null = () => null

/** While this PC follows a server, what the user presses is done there and comes back as the server's playback. The
 *  toggles go by that one: this PC can lack the wallpaper the server shows, or an engine that pauses */
export function setCommandForwarder(
  send: ((command: LanCommand) => void) | null,
  playback: () => LanPlaybackSnapshot | null = () => null
): void {
  toServer = send
  serverPlayback = playback
}

const wallpapersPause = emitter()

/** Only for a pause the user asked for: a quitting server also wakes its engines, and must not wake its clients' */
export const onUserPausedWallpapers = wallpapersPause.on

function pauseWallpapers(paused: boolean): void {
  setWallpapersPaused(paused)
  wallpapersPause.emit()
}

const COMMANDS: Record<LanCommand, (screen?: ScreenTarget) => unknown> = {
  next: nextItem,
  previous: previousItem,
  pause: pausePlaylist,
  resume: resumePlaylist,
  pauseWallpapers: () => { pauseWallpapers(true) },
  resumeWallpapers: () => { pauseWallpapers(false) }
}

export async function runCommand(command: LanCommand, screens?: readonly ScreenTarget[]): Promise<void> {
  for (const screen of screens ?? [undefined]) await COMMANDS[command](screen)
}

// the server sends nothing back when it already does what is asked, only this PC may still have to
function serverAlready(command: LanCommand): boolean {
  const playback = serverPlayback()
  if (!playback) return false
  if (command === 'pause' || command === 'resume') return playback.isPlaying === (command === 'resume')
  if (command === 'next' || command === 'previous') return false
  return !!playback.wallpapersPaused === (command === 'pauseWallpapers')
}

export async function userCommand(command: LanCommand, screens?: readonly ScreenTarget[]): Promise<PlaylistPlaybackState[]> {
  if (toServer && screens?.length !== 0) toServer(command)
  if (!toServer || serverAlready(command)) await runCommand(command, screens)
  return getPlaybackStates()
}

export function userToggle(): void {
  if (!toServer) togglePlayback()
  else void userCommand((serverPlayback() ?? getPlaybackState()).isPlaying ? 'pause' : 'resume')
}

export function userToggleWallpapers(): Promise<PlaylistPlaybackState[]> {
  const paused = serverPlayback()?.wallpapersPaused ?? areWallpapersPaused()
  return userCommand(paused ? 'resumeWallpapers' : 'pauseWallpapers')
}
