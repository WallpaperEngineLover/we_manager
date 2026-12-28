import { setTimeout as sleep } from 'timers/promises'
import { DEFAULT_ALIGNMENT } from '@shared/alignment'
import type { HotswapSettings, ScreenAssignment, ScreenTarget, WallpaperMeta } from '@shared/types'
import { getSplitScreens } from './config.service'
import { getWallpaper } from './library.service'
import { isScreenClaimed } from './display-claims'
import { hooks } from './display-state'
import { expandScreen, getScreenAssignments, showSpan, showSplitScreen, showWallpaper } from './display.service'
import { hotswapLweSettings } from './lwe-hotswap'
import { liveFpsOf } from './wallpaper.service'

// not part of a live patch: the wallpaper is applied again, and the engine decides whether that needs a new process
const RESTART_KEYS = ['customArgs', 'disabledEffects', 'enabledEffects', 'engineFlags', 'clampMode']

// a split takes the layout of its slots from the wallpaper and nothing else, and a single wallpaper would replace it
const SPLIT_LAYOUT_KEYS = ['scalingMode', 'zoom', 'offsetX', 'offsetY', 'alignment', 'cornerColor', 'imageAdjustments']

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
    alignment: 'alignment' in patch ? (patch.alignment ?? DEFAULT_ALIGNMENT) : undefined,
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

// an all-screens launch holds every screen until its last engine is up, a missing dependency's question for as long as it is open
const LAUNCH_WAIT_MS = 120_000
const LAUNCH_POLL_MS = 200

// a split's assignment names the wallpaper of its first slot, and a running engine takes settings only for that one
function inLaterSlot({ screen, wallpaperId, split }: ScreenAssignment, id: string): boolean {
  return split && wallpaperId !== id && !!getSplitScreens()[screen]?.slots.some((slot) => slot.wallpaperId === id)
}

const shownPlaces = (id: string) => getScreenAssignments().filter((place) => place.wallpaperId === id || inLaterSlot(place, id))

async function changeRunning(wallpaper: WallpaperMeta, patch: Partial<WallpaperMeta>): Promise<boolean> {
  if (needsRestart(patch)) return false
  const options = hotswapFromPatch(patch)
  const target = { wallpaperPath: wallpaper.localPath }
  if (!('fpsOverride' in patch)) return hotswapLweSettings(options, target)
  const fps = await liveFpsOf(wallpaper)
  return fps !== null && (await hotswapLweSettings({ ...options, fps }, target))
}

// showing it again now would win over the next wallpaper a playlist is just switching to
async function launchesDone(screens: ScreenTarget[]): Promise<boolean> {
  for (const deadline = Date.now() + LAUNCH_WAIT_MS; screens.some(isScreenClaimed); await sleep(LAUNCH_POLL_MS)) {
    if (Date.now() >= deadline) return false
  }
  return true
}

/**
 * Brings saved settings of a wallpaper to the screens showing it: live where the engine can take them, else it is shown
 * again. A playlist keeps its screen and nothing counts as a play. Answers with what went wrong
 */
export async function refreshWallpaper(id: string, patch: Partial<WallpaperMeta>): Promise<string[]> {
  const saved = getWallpaper(id)
  if (!saved || shownPlaces(id).length === 0) return []

  const changed = await changeRunning(saved, patch)
  const problems: string[] = []
  const refreshed = new Set<ScreenTarget>()
  // a hotswap held for a loading engine can fail a minute later: only screens still showing it get it again
  for (const { screen, span } of shownPlaces(id).filter((place) => !changed || inLaterSlot(place, id))) {
    const ready = await launchesDone(span ?? [screen])
    if (!ready) console.warn(`[Display] ${saved.title} keeps its old settings on ${screen}, a launch there did not finish`)
    const wallpaper = getWallpaper(id)
    // the launch waited for can have put it into a split or a span
    const place = shownPlaces(id).find((shown) => shown.screen === screen)
    const lead = place?.span?.[0] ?? screen
    if (!ready || !wallpaper || !place || refreshed.has(lead) || (place.split && !reachesSplit(patch))) continue
    refreshed.add(lead)
    // an unplugged screen keeps its assignment for when it is back
    if (!place.span && expandScreen(screen).length === 0) continue
    const volume = hooks.volumeSource?.(lead, id)
    try {
      if (place.span) await showSpan(wallpaper, place.span, { volume })
      else if (place.split) await showSplitScreen(screen)
      else await showWallpaper(wallpaper, screen, { volume })
    } catch (err) {
      problems.push((err as Error).message)
    }
  }
  return problems
}
