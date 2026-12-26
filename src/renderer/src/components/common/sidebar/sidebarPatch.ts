import type { HotswapSettings, WallpaperMeta } from '@shared/types'

// not part of a live patch: the wallpaper is applied again, and the engine decides whether that needs a new process
const RESTART_KEYS = ['customArgs', 'disabledEffects', 'enabledEffects', 'engineFlags', 'clampMode']

// a split takes the layout of its slots from the wallpaper and nothing else, and a single wallpaper would replace it
const SPLIT_LAYOUT_KEYS = ['scalingMode', 'zoom', 'offsetX', 'offsetY', 'cornerColor', 'imageAdjustments']

export function needsRestart(patch: Partial<WallpaperMeta>): boolean {
  return RESTART_KEYS.some((key) => key in patch)
}

export function reachesSplit(patch: Partial<WallpaperMeta>): boolean {
  return SPLIT_LAYOUT_KEYS.some((key) => key in patch)
}

export function hotswapFromPatch(patch: Partial<WallpaperMeta>): HotswapSettings {
  const xrayChanged = 'xrayFullReveal' in patch || 'xrayDisabled' in patch
  return {
    disabledObjects: patch.disabledObjects,
    enabledObjects: patch.enabledObjects,
    volume: patch.volumeOverride,
    xray: xrayChanged ? (patch.xrayDisabled ? 'disabled' : patch.xrayFullReveal ? 'full' : 'normal') : undefined,
    scaling: patch.scalingMode,
    zoom: patch.zoom,
    offsetX: patch.offsetX,
    offsetY: patch.offsetY,
    alignment: patch.alignment,
    disableParallax: patch.disableParallax,
    expandCanvas: patch.expandCanvas,
    repairAssets: patch.repairAssets,
    cornerColor: patch.cornerColor,
    imageAdjustments: patch.imageAdjustments,
    speed: patch.playbackSpeed,
    videoSegments: 'videoSegments' in patch ? (patch.videoSegments ?? []) : undefined,
    propertyOverrides: patch.propertyOverrides,
    audioSensitivity: patch.audioSensitivity,
    soundVolume: patch.soundVolume
  }
}
