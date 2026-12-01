import { openStore } from '../utils/safeStore'
import type { ScreenTarget } from '@shared/types'

interface StoreSchema {
  activeWallpaperId?: string
  assignments?: Record<ScreenTarget, string>
  splitActive?: Record<ScreenTarget, boolean>
  spanGroups?: Record<ScreenTarget, string[]>
}

const store = openStore<StoreSchema>()

export function getAssignments(): Record<ScreenTarget, string> {
  const assignments = store.get('assignments')
  if (assignments) return assignments
  const legacy = store.get('activeWallpaperId')
  return legacy ? { '*': legacy } : {}
}

function dropSplit(screen?: ScreenTarget): void {
  const current = store.get('splitActive') ?? {}

  if (screen === undefined) {
    if (Object.keys(current).length > 0) store.set('splitActive', {})
    return
  }

  if (!(screen in current)) return

  const next = { ...current }
  delete next[screen]
  store.set('splitActive', next)
}

export function getSpanGroups(): Record<ScreenTarget, string[]> {
  return store.get('spanGroups') ?? {}
}

export function spanGroupOf(screen: ScreenTarget): string[] | null {
  return Object.values(getSpanGroups()).find((screens) => screens.includes(screen)) ?? null
}

function dropSpans(screens?: readonly ScreenTarget[]): void {
  const groups = getSpanGroups()
  const left: Record<ScreenTarget, string[]> = {}
  const assignments = { ...getAssignments() }
  let changed = false

  for (const [lead, members] of Object.entries(groups)) {
    if (screens && !members.some((m) => screens.includes(m))) {
      left[lead] = members
      continue
    }
    changed = true
    for (const member of members) delete assignments[member]
  }

  if (!changed) return
  store.set('spanGroups', left)
  store.set('assignments', assignments)
}

export function setAssignment(screen: ScreenTarget, wallpaperId: string): void {
  dropSpans(screen === '*' ? undefined : [screen])
  const next = screen === '*' ? {} : { ...getAssignments() }
  if (screen !== '*') delete next['*']
  next[screen] = wallpaperId
  store.set('assignments', next)
  dropSplit(screen === '*' ? undefined : screen)
}

export function setSpanAssignment(screens: readonly ScreenTarget[], wallpaperId: string): void {
  dropSpans(screens)
  const next = { ...getAssignments() }
  delete next['*']
  for (const screen of screens) {
    next[screen] = wallpaperId
    dropSplit(screen)
  }
  store.set('assignments', next)
  store.set('spanGroups', { ...getSpanGroups(), [screens[0]]: [...screens] })
}

export function clearAssignment(screen?: ScreenTarget): void {
  dropSpans(screen === undefined ? undefined : [screen])
  if (screen === undefined) {
    store.set('assignments', {})
  } else {
    const next = { ...getAssignments() }
    delete next[screen]
    store.set('assignments', next)
  }
  dropSplit(screen)
}

export function markSplitActive(screen: ScreenTarget): void {
  store.set('splitActive', { ...store.get('splitActive'), [screen]: true })
}

export function splitActiveScreens(): ScreenTarget[] {
  return Object.keys(store.get('splitActive') ?? {})
}

export function isSplitActive(screen: ScreenTarget): boolean {
  return store.get('splitActive')?.[screen] === true
}

export function getActiveWallpaperId(): string | undefined {
  return Object.values(getAssignments())[0]
}
