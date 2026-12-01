export interface RestoreInput {
  skipped: boolean
  connected: boolean
  animated: boolean
  onDisk: boolean
  localPath: string
  running?: { split: boolean; span?: boolean; wallpaperPath: string }
  splitActive: boolean
  splitShowable: boolean
  span?: { connected: boolean } | null
  spanMember?: boolean
}

export type RestorePlan = 'skip' | 'split' | 'span' | 'wait' | 'wallpaper'

export function planRestore(input: RestoreInput): RestorePlan {
  if (input.skipped || !input.connected) return 'skip'
  if (input.spanMember) return 'skip'
  if (input.running?.split) return 'skip'
  if (input.span) {
    if (!input.animated) return 'skip'
    if (input.running?.span && input.running.wallpaperPath === input.localPath) return 'skip'
    return input.span.connected && input.onDisk ? 'span' : 'wait'
  }
  if (input.splitActive && input.splitShowable) return 'split'
  if (!input.animated) return 'skip'
  if (input.running && input.running.wallpaperPath === input.localPath) return 'skip'
  if (!input.onDisk) return 'wait'
  return 'wallpaper'
}

export function restorableSpans(
  groups: Readonly<Record<string, readonly string[]>>,
  connected: (screen: string) => boolean,
  unused: ReadonlySet<string>,
  settle = false
): Record<string, string[]> {
  const restorable: Record<string, string[]> = {}

  for (const [lead, members] of Object.entries(groups)) {
    const live = members.filter(connected)
    if (live.length === members.length || (!settle && !members.every((m) => connected(m) || unused.has(m)))) {
      restorable[lead] = [...members]
    } else if (live.length > 1) {
      restorable[live[0]] = live
    }
  }

  return restorable
}

export function playlistSkipScreens(skipResume: boolean, saved: readonly string[], active: readonly string[]): string[] {
  return skipResume ? [...saved] : [...active]
}

/** players nothing touched this session stay as saved */
export function mergePlayers<T>(
  saved: Readonly<Record<string, T>>,
  live: Readonly<Record<string, T>>,
  touched: readonly string[]
): Record<string, T> {
  const kept: Record<string, T> = {}

  for (const [screen, player] of Object.entries(saved)) {
    if (!touched.includes(screen)) kept[screen] = player
  }

  return { ...kept, ...live }
}

export function savedScreensFor(saved: readonly string[], screen?: string): string[] {
  return screen === undefined || screen === '*' ? [...saved] : saved.filter((name) => name === screen || name === '*')
}

export function mergeSkipScreens(...groups: readonly (readonly string[])[]): Set<string> {
  return new Set(groups.flat())
}

export function restoreSuperseded(
  assignedAtStart: string,
  assignedNow: string | undefined,
  useAtStart: number,
  useNow: number
): boolean {
  return assignedNow !== assignedAtStart || useNow !== useAtStart
}

export interface SplitTry {
  show: () => Promise<void>
  uses: () => number
  onError: (error: unknown) => void
}

// the try marks the screen once itself, a second mark means somebody else took it
export async function trySplit(attempt: SplitTry): Promise<'done' | 'left' | 'failed'> {
  const before = attempt.uses()

  try {
    await attempt.show()
    return 'done'
  } catch (error) {
    attempt.onError(error)
  }

  return attempt.uses() - before <= 1 ? 'failed' : 'left'
}
