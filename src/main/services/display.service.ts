import { IpcChannels } from '@shared/ipc-channels'
import type {
  EngineFlags,
  ScreenAssignment,
  ScreenTarget,
  SplitScreen,
  WallpaperMeta
} from '@shared/types'
import { getWallpaper } from './library.service'
import {
  applyWallpaperMeta,
  defaultVolumeArg,
  isAnimatedWallpaper,
  liveFpsOf,
  usesEngine,
  type ApplyOptions,
  type DependencyPrompt
} from './wallpaper.service'
import { ALL_SCREENS, getActiveScreens, type LweSplitSlot } from './lwe-args'
import { hotswapLweSettings, liveEngineFlagOptions, type HotswapOptions } from './lwe-hotswap'
import { coveredScreens, getRunningInstances, isLweRunning, onLweExit, stopLwe } from './lwe-instances'
import { launchLweAsync } from './lwe-launch'
import { supports } from './lwe-features'
import { resolveEngineFlags } from '@shared/engineFlags'
import { shownWallpaperIds } from '@shared/splitScreen'
import {
  clearAssignment,
  getAssignments,
  getSpanGroups,
  markSplitActive,
  setAssignment,
  setSpanAssignment,
  splitActiveScreens
} from './wallpaper-state.service'
import { getDefaultFps, getDisplayMode, getGlobalEngineFlags, getSplitScreens } from './config.service'
import { ensureDependencyInstalled } from './dependency.service'
import { wallpaperIsOnDisk } from '../utils/projectJson'
import { t } from '../i18n'
import {
  beginLaunch,
  claimScreen,
  claimStamp,
  commitLaunch,
  endLaunch,
  markScreenUsed,
  newerLaunchTakes,
  releaseScreen,
  screenUse
} from './display-claims'
import {
  hooks,
  launchChecks,
  launchStood,
  notifyCrash,
  send,
  watchLaunch
} from './display-state'
import { handleExit } from './display-crash'

export { registerDisplayCollaborators } from './display-state'

export function getDisplayTargets(): ScreenTarget[] {
  if (getDisplayMode() !== 'per-screen') return [ALL_SCREENS]
  const screens = getActiveScreens()
  return screens.length > 0 ? screens : [ALL_SCREENS]
}

/** '*' (or nothing) means every screen: one engine in shared mode, one per screen otherwise */
export function expandScreen(screen?: ScreenTarget, targets: ScreenTarget[] = getDisplayTargets()): ScreenTarget[] {
  if (screen === undefined || screen === ALL_SCREENS) return targets
  return targets.includes(screen) ? [screen] : []
}

function isShownOn(wallpaperId: string, targets: ScreenTarget[]): boolean {
  const assigned = getAssignments()
  return targets.some((target) => (assigned[target] ?? assigned[ALL_SCREENS]) === wallpaperId)
}

export function getScreenAssignments(): ScreenAssignment[] {
  const splits = new Set(splitActiveScreens())
  const groups = Object.values(getSpanGroups())

  return Object.entries(getAssignments()).map(([screen, wallpaperId]) => ({
    screen,
    wallpaperId,
    split: splits.has(screen),
    span: groups.find((members) => members.includes(screen)) ?? null
  }))
}

const busySources = new Map<string, () => string[]>()

export function setBusyWallpaperSource(name: string, source: () => string[]): void {
  busySources.set(name, source)
}

export function getWallpapersInUse(): Set<string> {
  const ids = shownWallpaperIds(getScreenAssignments(), getSplitScreens())
  for (const source of busySources.values()) for (const id of source()) ids.add(id)
  return ids
}

interface FlagChange {
  before: EngineFlags
  after: EngineFlags
}

interface EnginePush {
  flags?: FlagChange
  volume?: number
  /** the default FPS limit changed */
  fps?: boolean
  everywhere?: HotswapOptions
}

// only what differs: a resent hwdec would reopen the video decoder for nothing
function changedFlagOptions({ before, after }: FlagChange, wallpaper?: WallpaperMeta | null): HotswapOptions {
  const previous = liveEngineFlagOptions(resolveEngineFlags(before, wallpaper?.engineFlags))
  const next = liveEngineFlagOptions(resolveEngineFlags(after, wallpaper?.engineFlags))
  return Object.fromEntries(
    Object.entries(next).filter(([key, value]) => previous[key as keyof typeof previous] !== value)
  )
}

function hasOwnVolume(screen: string, wallpaperId: string, wallpaper?: WallpaperMeta | null): boolean {
  return wallpaper?.volumeOverride !== undefined || hooks.volumeSource?.(screen, wallpaperId) !== undefined
}

// null for a wallpaper with a limit of its own, and where only a new start gets to the default one
async function newDefaultFps(wallpaper?: WallpaperMeta | null): Promise<number | null> {
  return wallpaper?.fpsOverride === undefined ? liveFpsOf(wallpaper ?? { type: 'scene' }) : null
}

let fpsPushes = 0

// one request per engine: the engine keeps one pending request, a paused one reads only the newest
export async function pushToEngines({ flags, volume, fps, everywhere }: EnginePush): Promise<void> {
  const fpsPush = fps ? ++fpsPushes : 0
  const instances = getRunningInstances()
  const splitScreens = new Set(instances.filter((i) => i.split).map((i) => i.screen))
  const reached = new Set<string>()
  const pushes: Promise<boolean>[] = []
  for (const { screen, wallpaperId, span } of getScreenAssignments()) {
    if (span && span[0] !== screen) continue
    // split engines run every slot with the global flags and the default volume
    const split = splitScreens.has(screen)
    const wallpaper = split ? undefined : getWallpaper(wallpaperId)
    const options: HotswapOptions = { ...everywhere, ...(flags && changedFlagOptions(flags, wallpaper)) }
    if (volume !== undefined && (split || !hasOwnVolume(screen, wallpaperId, wallpaper))) options.volume = volume
    const limit = fps ? await newDefaultFps(wallpaper) : null
    // looking up a video's rate takes time, a push that came meanwhile knows the newer limits
    if (limit !== null && fpsPush === fpsPushes) options.fps = limit
    for (const covered of span ?? [screen]) reached.add(covered)
    if (Object.keys(options).length > 0) pushes.push(hotswapLweSettings(options, { screens: [screen] }))
  }
  if (everywhere) {
    for (const inst of instances) {
      if (!coveredScreens(inst).some((s) => reached.has(s))) pushes.push(hotswapLweSettings(everywhere, { screens: [inst.screen] }))
    }
  }
  await Promise.all(pushes)
}

/** On a playing screen the playlist player handles crashes. True when the wallpaper ended up on one of its screens */
export async function showWallpaper(
  wallpaper: WallpaperMeta,
  screen: ScreenTarget | undefined,
  { beforeLaunch, ...options }: Omit<ApplyOptions, 'screen' | 'span'> & { beforeLaunch?: (screens: ScreenTarget[]) => void } = {}
): Promise<boolean> {
  const targets = expandScreen(screen)
  if (targets.length === 0) throw new Error(`Screen ${screen} is not connected`)

  beforeLaunch?.(targets)
  const engine = usesEngine(wallpaper)
  const stamps = beginLaunch(targets)
  try {
    for (const target of targets) {
      const stamp = stamps.get(target) ?? 0
      if (newerLaunchTakes(target, stamp)) continue
      claimStamp(target, stamp)
      const applied = await applyWallpaperMeta(wallpaper, { ...options, screen: target, overtaken: () => newerLaunchTakes(target, stamp) })
      if (applied === null || !launchStood(engine, target) || !commitLaunch(target, stamp)) continue
      setAssignment(target, wallpaper.id)
      // only a wallpaper that crashed on launch before needs its fresh launches watched
      if (wallpaper.compat?.freshLaunch === 'crash') watchLaunch(wallpaper.id, target)
    }
  } finally {
    endLaunch(stamps)
  }
  send(IpcChannels.EVENT_DISPLAY_CHANGED)
  return isShownOn(wallpaper.id, targets)
}

export class SplitUnavailableError extends Error {}

export class SpanUnavailableError extends Error {}

export function isSpanShown(wallpaperId: string, screens: readonly ScreenTarget[]): boolean {
  const lead = Object.entries(getSpanGroups()).find(
    ([, members]) => members.length === screens.length && members.every((screen) => screens.includes(screen))
  )?.[0]

  return lead !== undefined && getAssignments()[lead] === wallpaperId && isLweRunning(lead)
}

export async function showSpan(
  wallpaper: WallpaperMeta,
  screens: ScreenTarget[],
  options: Pick<ApplyOptions, 'volume' | 'dependencyPrompt' | 'forceFresh'> & { beforeLaunch?: (screens: ScreenTarget[]) => void } = {}
): Promise<boolean> {
  const { beforeLaunch, ...launch } = options
  if (getDisplayMode() !== 'per-screen') throw new SpanUnavailableError(t('span.needsPerScreen'))
  const connected = getDisplayTargets()
  const group = connected.filter((screen) => screens.includes(screen))
  if (group.length !== new Set(screens).size) throw new SpanUnavailableError(t('span.notConnected'))
  if (group.length < 2) throw new SpanUnavailableError(t('span.needsTwo'))
  if (!usesEngine(wallpaper)) throw new SpanUnavailableError(t('span.needsEngine'))
  if (!supports('span')) throw new SpanUnavailableError(t('display.spanEngineTooOld'))

  const lead = group[0]
  const stamps = beginLaunch(group)
  const overtaken = (): boolean => group.some((screen) => newerLaunchTakes(screen, stamps.get(screen) ?? 0))
  try {
    if (overtaken()) return false
    for (const screen of group) claimStamp(screen, stamps.get(screen) ?? 0)
    beforeLaunch?.(group)
    const applied = await applyWallpaperMeta(wallpaper, { ...launch, screen: lead, span: group, overtaken })
    if (applied === null || !isLweRunning(lead) || !group.every((screen) => commitLaunch(screen, stamps.get(screen) ?? 0))) return false
    setSpanAssignment(group, wallpaper.id)
    if (wallpaper.compat?.freshLaunch === 'crash') watchLaunch(wallpaper.id, lead)
  } finally {
    endLaunch(stamps)
  }
  send(IpcChannels.EVENT_DISPLAY_CHANGED)
  return true
}

export async function showSplitScreen(
  screen: ScreenTarget,
  beforeLaunch?: () => void,
  dependencyPrompt: DependencyPrompt = 'always',
  skipMissing = false
): Promise<void> {
  if (getDisplayMode() !== 'per-screen' || screen === ALL_SCREENS) throw new SplitUnavailableError(t('split.needsPerScreen'))
  if (!getDisplayTargets().includes(screen)) throw new SplitUnavailableError(`Screen ${screen} is not connected`)
  if (!supports('splitScreen')) throw new SplitUnavailableError(t('split.engineTooOld'))
  const claim = { stamp: claimScreen(screen) }
  try {
    await launchSplit(screen, claim, beforeLaunch, dependencyPrompt, skipMissing)
  } finally {
    releaseScreen(screen, claim.stamp)
  }
}

async function launchSplit(
  screen: ScreenTarget,
  claim: { stamp: number },
  beforeLaunch: (() => void) | undefined,
  dependencyPrompt: DependencyPrompt,
  skipMissing: boolean
): Promise<void> {

  const split = getSplitScreens()[screen]
  const slots: LweSplitSlot[] = []
  const shown: WallpaperMeta[] = []
  for (const { slot, wallpaper, path: slotPath } of showableSplitSlots(screen, skipMissing)) {
    try {
      await ensureDependencyInstalled(wallpaper, dependencyPrompt)
    } catch (err) {
      if (dependencyPrompt === 'never') continue
      throw err
    }
    slots.push({
      path: slotPath,
      scalingMode: slot.scalingMode ?? wallpaper.scalingMode,
      zoom: wallpaper.zoom,
      offsetX: wallpaper.offsetX,
      offsetY: wallpaper.offsetY,
      alignment: wallpaper.alignment,
      cornerColor: wallpaper.cornerColor,
      imageAdjustments: wallpaper.imageAdjustments
    })
    shown.push(wallpaper)
  }
  if (slots.length === 0 || !split) throw new SplitUnavailableError(t('split.empty'))
  if (newerLaunchTakes(screen, claim.stamp)) {
    // restore leaves the screen to whoever took it, a split somebody asked for goes on
    if (!beforeLaunch) return
    releaseScreen(screen, claim.stamp)
    claim.stamp = claimScreen(screen)
  }
  beforeLaunch?.()

  // overrides would hit every slot by id, so slots play as published
  await launchLweAsync(slots[0].path, {
    screen,
    split: { layout: split.layout, slots },
    engineFlags: resolveEngineFlags(getGlobalEngineFlags()),
    fps: getDefaultFps() ?? undefined,
    volume: defaultVolumeArg(),
    forceFresh: true
  })
  if (!isLweRunning(screen) || !commitLaunch(screen, claim.stamp)) return
  setAssignment(screen, shown[0].id)
  markSplitActive(screen)
  send(IpcChannels.EVENT_DISPLAY_CHANGED)
}

export async function stopDisplay(screen?: ScreenTarget): Promise<void> {
  // no expandScreen here, it shells out
  const target = screen === ALL_SCREENS ? undefined : screen
  for (const used of target === undefined ? [...screenUse.keys()] : [target]) markScreenUsed(used)
  await stopLwe(target)
  clearAssignment(target)
  send(IpcChannels.EVENT_DISPLAY_CHANGED)
}

export async function testFreshLaunch(wallpaperId: string, screen?: ScreenTarget): Promise<void> {
  const wallpaper = getWallpaper(wallpaperId)
  if (!wallpaper) throw new Error(`Wallpaper ${wallpaperId} not found in library`)
  const target = expandScreen(screen)[0]
  if (!target) throw new Error('No screen to test on')
  const stamp = claimScreen(target)
  try {
    await applyWallpaperMeta(wallpaper, { screen: target, forceFresh: true })
  } finally {
    releaseScreen(target, stamp)
  }
  if (launchStood(usesEngine(wallpaper), target) && commitLaunch(target, stamp)) setAssignment(target, wallpaper.id)
  send(IpcChannels.EVENT_DISPLAY_CHANGED)
  watchLaunch(wallpaper.id, target, () => { notifyCrash(getWallpaper(wallpaper.id) ?? wallpaper, target, 'launch', t('crash.testPassed')) }
  )
}

export function forgetAssignments(): void {
  for (const target of screenUse.keys()) markScreenUsed(target)
  clearAssignment()
  send(IpcChannels.EVENT_DISPLAY_CHANGED)
}

export async function resetDisplays(): Promise<void> {
  for (const timer of launchChecks.values()) clearTimeout(timer)
  launchChecks.clear()
  await stopDisplay()
}

export function initDisplay(): void {
  onLweExit((info) => {
    void handleExit(info, showSplitScreen).catch((err: unknown) => { console.error('[Display] Crash handling failed:', err) })
  })
}

// a manual show lets the engine report a missing folder
export function showableSplitSlots(screen: ScreenTarget, onDiskOnly = true): { slot: SplitScreen['slots'][number]; wallpaper: WallpaperMeta; path: string }[] {
  return (getSplitScreens()[screen]?.slots ?? []).flatMap((slot) => {
    const wallpaper = getWallpaper(slot.wallpaperId)
    const localPath = wallpaper?.localPath
    return wallpaper && localPath && isAnimatedWallpaper(wallpaper) && (!onDiskOnly || wallpaperIsOnDisk(localPath)) ? [{ slot, wallpaper, path: localPath }] : []
  })
}
