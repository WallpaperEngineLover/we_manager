import type { Profile, ScheduleAction, ScreenAction, ScreenTarget, WallpaperMeta } from '@shared/types'
import { countApplied, getWallpaper } from './library.service'
import { getPlaylist } from './playlist.service'
import { getDisplayMode, getSplitScreens } from './config.service'
import {
  expandScreen,
  getDisplayTargets,
  isSpanShown,
  showSpan,
  showSplitScreen,
  showWallpaper,
  SpanUnavailableError,
  SplitUnavailableError,
  stopDisplay
} from './display.service'
import { available } from './playlist-order'
import { returnToPlaylist, startPlaylist, stopPlaylist } from './playlist-player.service'
import { getProfile } from './profile.service'
import { t } from '../i18n'

const runningWallpapers = new Map<string, number>()

/** Wallpapers a rule is in the middle of starting, so they are not optimized or deleted under it */
export function runningWallpaperIds(): string[] {
  return [...runningWallpapers.keys()]
}

async function whileStarting<T>(ids: string[], work: () => Promise<T>): Promise<T> {
  for (const id of ids) runningWallpapers.set(id, (runningWallpapers.get(id) ?? 0) + 1)
  try {
    return await work()
  } finally {
    for (const id of ids) {
      const left = (runningWallpapers.get(id) ?? 1) - 1
      if (left > 0) runningWallpapers.set(id, left)
      else runningWallpapers.delete(id)
    }
  }
}

function wallpaperToShow(id: string): WallpaperMeta {
  const wallpaper = getWallpaper(id)
  if (!wallpaper) throw new Error(t('rules.wallpaperGone'))
  if (!available(id)) throw new Error(t('rules.wallpaperMissing', { title: wallpaper.title }))
  return wallpaper
}

async function runWallpaper(wallpaperId: string, screen: ScreenTarget): Promise<void> {
  const wallpaper = wallpaperToShow(wallpaperId)
  const beforeLaunch = (screens: ScreenTarget[]): void => { for (const s of screens) stopPlaylist(s) }
  const shown = await whileStarting([wallpaper.id], () => showWallpaper(wallpaper, screen, { dependencyPrompt: 'once', beforeLaunch }))
  if (shown) countApplied(wallpaper.id)
}

async function runSplit(wallpaperId: string, screen: ScreenTarget): Promise<void> {
  const slotIds = (getSplitScreens()[screen]?.slots ?? []).map((slot) => slot.wallpaperId)
  try {
    // nobody is there to see a launch fail on a drive that is not mounted, so those slots are left out
    await whileStarting(slotIds, () => showSplitScreen(screen, () => { stopPlaylist(screen) }, 'once', true))
  } catch (err) {
    if (!(err instanceof SplitUnavailableError)) throw err
    console.error(`[Rules] the split on ${screen} can't be shown, going back to its first wallpaper:`, err)
    await runWallpaper(wallpaperId, screen)
  }
}

async function runSpan(wallpaperId: string, screens: string[], screen: ScreenTarget): Promise<void> {
  const wallpaper = wallpaperToShow(wallpaperId)
  if (isSpanShown(wallpaper.id, screens)) return
  try {
    for (const s of screens) stopPlaylist(s)
    await whileStarting([wallpaper.id], () => showSpan(wallpaper, screens, { dependencyPrompt: 'once' }))
  } catch (err) {
    if (!(err instanceof SpanUnavailableError)) throw err
    console.error(`[Rules] the span over ${screens.join(', ')} can't be shown, showing the wallpaper on ${screen}:`, err)
    await runWallpaper(wallpaperId, screen)
  }
}

export async function runScreenAction(action: ScreenAction, screen: ScreenTarget): Promise<void> {
  switch (action.type) {
    case 'wallpaper':
      return runWallpaper(action.wallpaperId, screen)
    case 'split':
      return runSplit(action.wallpaperId, screen)
    case 'span':
      return runSpan(action.wallpaperId, action.screens, screen)
    case 'playlist':
      if (action.itemId) {
        if (await returnToPlaylist(action.playlistId, screen, action.itemId, action.paused)) return
        // the wallpaper a playlist stood on is still there when the playlist is not
        if (action.paused) return runWallpaper(action.itemId, screen)
      }
      if (!getPlaylist(action.playlistId)) throw new Error(t('rules.playlistGone'))
      startPlaylist(action.playlistId, screen)
      return
    default:
      stopPlaylist(screen)
      await stopDisplay(screen)
  }
}

/**
 * What a profile does on the screens there are now: a '*' entry goes first so an entry for one screen can follow it.
 * A profile from the other display mode or with a monitor that is gone is not lost: entries for screens that are
 * not there are skipped, and in shared mode (one '*' target) the first of them stands in for all screens
 */
function profileEntries(profile: Profile, targets = getDisplayTargets()): [ScreenTarget, ScreenAction][] {
  const entries = Object.entries(profile.screens)
  const known = entries.filter(([screen]) => screen === '*' || targets.includes(screen))
  if (known.length === 0 && targets.includes('*') && entries.length > 0) known.push(['*', entries[0][1]])
  return known.sort(([a], [b]) => Number(b === '*') - Number(a === '*'))
}

// false when what it needs is gone or on a drive that is not mounted. A split does without the slots it can't show
function canRun(action: ScreenAction): boolean {
  if (action.type === 'stop' || action.type === 'split') return true
  if (action.type === 'playlist') return (getPlaylist(action.playlistId)?.items.length ?? 0) > 0
  return available(action.wallpaperId)
}

// one wallpaper on all screens leaves nothing for a single one, the rule keeps its screen for the per-screen mode
const ruleScreen = (screen: ScreenTarget): ScreenTarget => (getDisplayMode() === 'per-screen' ? screen : '*')

/** The screens an action will change, none of those it can only fail on */
export function actionScreens(action: ScheduleAction, screen: ScreenTarget, targets = getDisplayTargets()): ScreenTarget[] {
  if (action.type !== 'profile') return canRun(action) ? expandScreen(ruleScreen(screen), targets) : []
  const profile = getProfile(action.profileId)
  return profile ? profileEntries(profile, targets).flatMap(([s, entry]) => (canRun(entry) ? expandScreen(s, targets) : [])) : []
}

export async function applyProfile(profileId: string): Promise<void> {
  const profile = getProfile(profileId)
  if (!profile) throw new Error(t('profiles.gone'))

  const failed: string[] = []
  for (const [screen, action] of profileEntries(profile)) {
    await runScreenAction(action, screen).catch((err: unknown) => {
      console.error(`[Profile] "${profile.name}" failed on ${screen}:`, err)
      failed.push(screen)
    })
  }
  if (failed.length > 0) throw new Error(t('profiles.failedOn', { name: profile.name, screens: failed.join(', ') }))
}

export async function runAction(action: ScheduleAction, screen: ScreenTarget): Promise<void> {
  if (action.type === 'profile') await applyProfile(action.profileId)
  else await runScreenAction(action, ruleScreen(screen))
}
