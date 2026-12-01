import type { ScreenTarget, WallpaperMeta } from '@shared/types'
import { getWallpaper } from './library-store'
import { isAnimatedWallpaper } from './wallpaper.service'
import { ALL_SCREENS, getUnusedScreens } from './lwe-args'
import { getLweStatus } from './lwe-binary'
import { getRunningInstances, type RunningInstance } from './lwe-instances'
import { getAssignments, isSplitActive, getSpanGroups } from './wallpaper-state.service'
import { planRestore, restorableSpans, restoreSuperseded, trySplit, type RestoreInput } from './restore-plan'
import { screenUseCount } from './display-claims'
import { getDisplayTargets, showSplitScreen, showSpan, showWallpaper, showableSplitSlots, SpanUnavailableError, wallpaperIsOnDisk } from './display.service'
import type { VolumeSource } from './display-state'

const SPLIT_RETRY_MS = 3000

function engineOf(inst?: RunningInstance): RestoreInput['running'] {
  return inst ? { split: !!inst.split, span: !!inst.span, wallpaperPath: inst.wallpaperPath } : undefined
}

// a restore waiting for a retry must not start an engine after the shutdown kill
let restoreRun = 0
let restoreCancelled = false

export function cancelRestore(): void {
  restoreCancelled = true
  restoreRun++
}

function splitTry(screen: ScreenTarget) {
  return trySplit({
    show: () => showSplitScreen(screen, undefined, 'never', true),
    uses: () => screenUseCount(screen),
    onError: (err) => { console.error(`[Display] Could not restore the split on ${screen}:`, (err as Error).message) }
  })
}

async function retrySplit(
  run: number,
  screen: ScreenTarget,
  wallpaper: WallpaperMeta | null | undefined,
  input: RestoreInput,
  volumeFor?: VolumeSource
): Promise<void> {
  const settled = screenUseCount(screen)
  await new Promise((resolve) => setTimeout(resolve, SPLIT_RETRY_MS))
  if (run !== restoreRun || screenUseCount(screen) !== settled) return
  if ((await splitTry(screen)) !== 'failed' || !wallpaper || run !== restoreRun) return

  // the failed tries changed what is running
  const live = getRunningInstances().find((inst) => inst.screen === screen)
  if (planRestore({ ...input, splitActive: false, running: engineOf(live) }) !== 'wallpaper') return

  console.log(`[Display] Restoring ${wallpaper.title} on ${screen} instead of its split`)
  await showWallpaper(wallpaper, screen, { dependencyPrompt: 'never', volume: volumeFor?.(screen, wallpaper.id) })
}

export async function restoreAssignedWallpapers(
  skipScreens: ReadonlySet<ScreenTarget> = new Set(),
  volumeFor?: VolumeSource
): Promise<void> {
  if (restoreCancelled || !getLweStatus().installed) return
  await restoreScreens(++restoreRun, skipScreens, volumeFor, undefined, 0)
}

const RESTORE_RETRIES = 5

// the span over its screens, or the wallpaper on each of them when the engine can't span
async function restoreSpan(
  wallpaper: WallpaperMeta,
  screen: ScreenTarget,
  group: ScreenTarget[],
  useAtStart: Map<string, number>,
  volumeFor: VolumeSource | undefined
): Promise<void> {
  const wallpaperId = wallpaper.id
  const memberChanged = group.slice(1).some(
    (member) => useAtStart.has(member) && restoreSuperseded(wallpaperId, getAssignments()[member], useAtStart.get(member) ?? 0, screenUseCount(member))
  )
  if (memberChanged) {
    console.log(`[Display] Leaving the span over ${group.join(', ')}, a screen of it changed while restoring`)
    return
  }
  console.log(`[Display] Restoring ${wallpaper.title} over ${group.join(', ')}`)
  try {
    await showSpan(wallpaper, group, { dependencyPrompt: 'never', volume: volumeFor?.(screen, wallpaperId) })
  } catch (err) {
    if (!(err instanceof SpanUnavailableError)) throw err
    console.warn(`[Display] Span over ${group.join(', ')} is not available (${err.message}), restoring the wallpaper on each screen`)
    for (const member of group) {
      await showWallpaper(wallpaper, member, { dependencyPrompt: 'never', volume: volumeFor?.(member, wallpaperId) })
    }
  }
}

interface RestoreContext {
  skipScreens: ReadonlySet<ScreenTarget>
  targets: Set<string>
  running: Map<string, RunningInstance>
  spanGroups: Record<string, ScreenTarget[]>
}

function restoreInputFor(screen: ScreenTarget, wallpaper: WallpaperMeta | null | undefined, ctx: RestoreContext): RestoreInput {
  const localPath = wallpaper?.localPath ?? ''
  const splitActive = isSplitActive(screen)
  const group = ctx.spanGroups[screen]
  return {
    skipped: ctx.skipScreens.has(screen),
    connected: ctx.targets.has(screen),
    animated: !!wallpaper && isAnimatedWallpaper(wallpaper),
    onDisk: !!localPath && wallpaperIsOnDisk(localPath),
    localPath,
    running: engineOf(ctx.running.get(screen)),
    splitActive,
    splitShowable: splitActive && showableSplitSlots(screen).length > 0,
    span: group ? { connected: group.every((member) => ctx.targets.has(member)) } : null,
    spanMember: !group && Object.values(ctx.spanGroups).some((members) => members.includes(screen))
  }
}

interface PlanJob {
  run: number
  screen: ScreenTarget
  wallpaper: WallpaperMeta | null | undefined
  group: ScreenTarget[] | undefined
  input: RestoreInput
  useAtStart: Map<string, number>
  volumeFor: VolumeSource | undefined
}

async function carryOutPlan(plan: ReturnType<typeof planRestore>, job: PlanJob): Promise<void> {
  const { run, screen, wallpaper, group, input, useAtStart, volumeFor } = job
  if (plan === 'split') {
    console.log(`[Display] Restoring split on ${screen}`)
    if ((await splitTry(screen)) === 'failed') {
      void retrySplit(run, screen, wallpaper, input, volumeFor).catch((err: unknown) => {
        console.error(`[Display] Could not restore ${screen}:`, (err as Error).message)
      })
    }
    return
  }
  if (!wallpaper) return
  if (plan === 'span' && group) {
    await restoreSpan(wallpaper, screen, group, useAtStart, volumeFor)
    return
  }
  console.log(`[Display] Restoring ${wallpaper.title} on ${screen}`)
  await showWallpaper(wallpaper, screen, { dependencyPrompt: 'never', volume: volumeFor?.(screen, wallpaper.id) })
}

async function restoreScreens(
  run: number,
  skipScreens: ReadonlySet<ScreenTarget>,
  volumeFor: VolumeSource | undefined,
  only: readonly ScreenTarget[] | undefined,
  attempt: number,
  carried?: { useAtStart: Map<string, number>; targets?: Set<string> }
): Promise<void> {
  const saved = Object.fromEntries(Object.entries(getAssignments()).filter(([screen]) => !only || only.includes(screen)))
  // judged against the first pass, a launch started since has taken the screen
  const useAtStart = new Map(Object.keys(saved).map((screen) => [screen, carried?.useAtStart.get(screen) ?? screenUseCount(screen)]))
  const targets = carried?.targets ?? new Set(getDisplayTargets())
  const running = new Map(getRunningInstances().map((inst) => [inst.screen, inst]))
  const savedGroups = getSpanGroups()
  // '*' is an old single-wallpaper assignment, restorable in shared mode only
  const missing = Object.keys(saved).filter((screen) => screen !== ALL_SCREENS && !targets.has(screen) && !skipScreens.has(screen))
  const unused = missing.length > 0 || Object.keys(savedGroups).length > 0 ? new Set(getUnusedScreens()) : new Set<string>()
  const spanGroups = restorableSpans(savedGroups, (screen) => targets.has(screen), unused, attempt >= RESTORE_RETRIES)
  const waiting = new Set(missing.filter((screen) => !unused.has(screen)))
  for (const [screen, wallpaperId] of Object.entries(saved)) {
    if (run !== restoreRun) return
    const wallpaper = getWallpaper(wallpaperId)
    const group = spanGroups[screen]
    const input = restoreInputFor(screen, wallpaper, { skipScreens, targets, running, spanGroups })
    const plan = planRestore(input)
    if (plan === 'wait') waiting.add(screen)
    if (plan === 'skip' || plan === 'wait') continue
    // an earlier screen takes 2s or more, Play, the tray or a playlist may have taken this one since
    if (restoreSuperseded(wallpaperId, getAssignments()[screen], useAtStart.get(screen) ?? 0, screenUseCount(screen))) {
      console.log(`[Display] Leaving ${screen}, it changed while restoring`)
      continue
    }
    try {
      await carryOutPlan(plan, { run, screen, wallpaper, group, input, useAtStart, volumeFor })
    } catch (err) {
      console.error(`[Display] Could not restore ${wallpaper?.title ?? wallpaperId} on ${screen}:`, (err as Error).message)
    }
  }

  if (waiting.size === 0) return
  if (attempt >= RESTORE_RETRIES) {
    console.log(`[Display] Gave up restoring ${[...waiting].join(', ')}, still waiting after ${RESTORE_RETRIES} tries`)
    return
  }
  await new Promise((resolve) => setTimeout(resolve, SPLIT_RETRY_MS))
  if (run !== restoreRun) return
  const onlyFolders = [...waiting].every((screen) => targets.has(screen))
  const lastPass = attempt + 1 >= RESTORE_RETRIES
  const retryScreens = lastPass ? [...new Set([...waiting, ...[...waiting].flatMap((screen) => savedGroups[screen] ?? [])])] : [...waiting]
  await restoreScreens(run, skipScreens, volumeFor, retryScreens, attempt + 1, {
    useAtStart,
    targets: onlyFolders ? targets : undefined
  })
}
