import type { ScreenTarget } from '@shared/types'

// bumped by every launch and stop of a screen, so a restore can tell it was overtaken
export const screenUse = new Map<string, number>()

export function markScreenUsed(screen: ScreenTarget): number {
  const count = (screenUse.get(screen) ?? 0) + 1
  screenUse.set(screen, count)

  return count
}

export function screenUseCount(screen: ScreenTarget): number {
  return screenUse.get(screen) ?? 0
}

const screenCommitted = new Map<string, number>()

export function newerLaunchLanded(screen: ScreenTarget, stamp: number): boolean {
  return (screenCommitted.get(screen) ?? 0) > stamp
}

const screenClaims = new Map<string, number>()

export function claimStamp(screen: ScreenTarget, stamp: number): void {
  if ((screenClaims.get(screen) ?? 0) < stamp) screenClaims.set(screen, stamp)
}

export function claimScreen(screen: ScreenTarget): number {
  const stamp = markScreenUsed(screen)
  claimStamp(screen, stamp)

  return stamp
}

export function releaseScreen(screen: ScreenTarget, stamp: number): void {
  if (screenClaims.get(screen) === stamp) screenClaims.delete(screen)
}

export function newerLaunchTakes(screen: ScreenTarget, stamp: number): boolean {
  return newerLaunchLanded(screen, stamp) || (screenClaims.get(screen) ?? 0) > stamp
}

export function commitLaunch(screen: ScreenTarget, stamp: number): boolean {
  if (newerLaunchLanded(screen, stamp)) return false
  screenCommitted.set(screen, stamp)

  return true
}
