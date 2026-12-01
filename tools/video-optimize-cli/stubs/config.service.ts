import { DEFAULT_VIDEO_SETTINGS, type VideoToolSettings } from '@shared/video-tools'

let settings: VideoToolSettings = { ...DEFAULT_VIDEO_SETTINGS }

export function setVideoToolSettings(patch: Partial<VideoToolSettings>): void {
  settings = { ...DEFAULT_VIDEO_SETTINGS, backupOriginal: false, ...patch }
}

export function getVideoToolSettings(): VideoToolSettings {
  return settings
}

/** there is no Steam workshop folder to protect here, the CLI refuses those by their path (isSteamManagedPath) */
export function getConfiguredWorkshopPath(): string | null {
  return null
}
