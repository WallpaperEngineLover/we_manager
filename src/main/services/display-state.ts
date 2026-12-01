import { IpcChannels } from '@shared/ipc-channels'
import type { CrashEvent, CrashPhase, ScreenTarget, WallpaperCompat, WallpaperMeta } from '@shared/types'
import { getWallpaper } from './library-store'
import { updateWallpaper } from './library-records'
import { getRunningInstances, isLweRunning } from './lwe-instances'
import { sendToRenderer } from '../utils/notifyWindow'

export type VolumeSource = (screen: ScreenTarget, wallpaperId: string) => number | undefined

export const hooks: {
  playlistRecovery: ((screen: ScreenTarget, wallpaperId: string) => boolean) | null
  volumeSource: VolumeSource | null
} = { playlistRecovery: null, volumeSource: null }

const LAUNCH_CHECK_MS = 20_000
// a killed engine still resolves its launch
export function launchStood(engine: boolean, screen: ScreenTarget): boolean {
  return !engine || isLweRunning(screen)
}

export const RELAUNCH_COOLDOWN_MS = 60_000

export const lastAutoRelaunch = new Map<ScreenTarget, number>()
export const launchChecks = new Map<ScreenTarget, ReturnType<typeof setTimeout>>()

export function send(channel: string, payload?: unknown): void {
  sendToRenderer(channel, payload)
}

export function registerDisplayCollaborators(collaborators: { volumeSource: VolumeSource; playlistRecovery: (screen: ScreenTarget, wallpaperId: string) => boolean }): void {
  hooks.volumeSource = collaborators.volumeSource
  hooks.playlistRecovery = collaborators.playlistRecovery
}

export function patchCompat(wallpaper: WallpaperMeta, patch: Partial<WallpaperCompat>): void {
  updateWallpaper(wallpaper.id, { compat: { ...wallpaper.compat, ...patch } })
  send(IpcChannels.EVENT_LIBRARY_CHANGED)
}

export function watchLaunch(wallpaperId: string, screen: ScreenTarget, onSurvived?: () => void): void {
  clearTimeout(launchChecks.get(screen))
  launchChecks.set(
    screen,
    setTimeout(() => {
      launchChecks.delete(screen)
      const wallpaper = getWallpaper(wallpaperId)
      const inst = getRunningInstances().find((i) => i.screen === screen)
      if (!wallpaper || !inst || inst.wallpaperPath !== wallpaper.localPath || inst.swappedAt !== null) return
      if (wallpaper.compat?.freshLaunch !== 'ok') patchCompat(wallpaper, { freshLaunch: 'ok' })
      onSurvived?.()
    }, LAUNCH_CHECK_MS)
  )
}

export function notifyCrash(wallpaper: WallpaperMeta, screen: ScreenTarget, phase: CrashPhase, outcome: string): void {
  const event: CrashEvent = { wallpaperId: wallpaper.id, title: wallpaper.title, screen, phase, outcome }
  send(IpcChannels.EVENT_WALLPAPER_CRASHED, event)
}
