import { openStore } from '../utils/safeStore'
import { upsertById } from '../utils/collections'
import { nativeTheme } from 'electron'
import { randomUUID } from 'crypto'
import { IpcChannels } from '@shared/ipc-channels'
import type { ScheduleRule } from '@shared/types'
import { dueTimeRules } from '@shared/schedule'
import { setBusyWallpaperSource } from './display.service'
import { runAction, runningWallpaperIds } from './rule-actions.service'
import { desktopIsDark } from '../utils/desktopTheme'
import { desktopPrefersDark, refreshDesktopTheme } from '../utils/platform'
import { sendToRenderer } from '../utils/notifyWindow'

interface ScheduleStore {
  rules: ScheduleRule[]
  /** When the schedule was last checked, so rules that came due while the app was closed still fire */
  lastTick: number | null
}

const store = openStore<ScheduleStore>({
  name: 'schedule',
  defaults: { rules: [], lastTick: null }
})

const TICK_MS = 30_000
// rules older than this are not caught up on after a long time closed
const MAX_CATCH_UP_MS = 7 * 24 * 60 * 60 * 1000

let timer: ReturnType<typeof setInterval> | null = null
let lastDark: boolean | null = null
let portalAnswered = false

export function getScheduleRules(): ScheduleRule[] {
  return store.get('rules')
}

const hasTimeRules = (): boolean => store.get('rules').some((r) => r.enabled && r.trigger.type === 'time')

// without a time rule nothing reads it, and each write is a disk write every half minute
function noteTick(now: number): void {
  if (hasTimeRules()) store.set('lastTick', now)
}

export function saveScheduleRule(rule: Omit<ScheduleRule, 'id'> & { id?: string }): ScheduleRule {
  const saved: ScheduleRule = { ...rule, id: rule.id ?? randomUUID() }
  // the first time rule must not catch up on the time before it
  if (!hasTimeRules()) store.set('lastTick', Date.now())
  store.set('rules', upsertById(store.get('rules'), saved))
  return saved
}

export function deleteScheduleRule(id: string): void {
  store.set('rules', store.get('rules').filter((r) => r.id !== id))
}

export async function runRule(rule: ScheduleRule): Promise<void> {
  console.log(`[Schedule] Running "${rule.name}" on ${rule.screen}`)
  await runAction(rule.action, rule.screen)
  sendToRenderer(IpcChannels.EVENT_SCHEDULE_FIRED, rule.name)
}

// one after another, a later rule for a single screen has to land after an earlier one for all of them
async function runAll(rules: readonly ScheduleRule[]): Promise<void> {
  for (const rule of rules) {
    await runRule(rule).catch((err: unknown) => { console.error(`[Schedule] "${rule.name}" failed:`, err) })
  }
}

function dueRules(now: number): ScheduleRule[] {
  const last = store.get('lastTick')
  if (last === null || last >= now) return []
  const from = new Date(Math.max(last, now - MAX_CATCH_UP_MS))
  return dueTimeRules(store.get('rules'), from, new Date(now))
}

function tick(): void {
  const now = Date.now()
  const due = dueRules(now)
  noteTick(now)
  void runAll(due)
  void followTheme()
}

const themeRules = (): ScheduleRule[] => store.get('rules').filter((r) => r.enabled && r.trigger.type === 'theme')

// Electron only reports a desktop change while the app follows the desktop's theme, so the tick looks too
async function followTheme(maxAgeMs?: number): Promise<void> {
  if (themeRules().length > 0) await refreshDesktopTheme(maxAgeMs)
  checkTheme()
}

function checkTheme(): void {
  const rules = themeRules()
  const answered = rules.length > 0 && desktopPrefersDark() !== null
  // the app's own theme stands in until the portal answers, its first answer is no change of the desktop
  const before = answered === portalAnswered ? lastDark : null
  portalAnswered = answered
  lastDark = rules.length > 0 ? desktopIsDark() : null
  if (before === null || lastDark === null || lastDark === before) return
  const theme = lastDark ? 'dark' : 'light'
  void runAll(rules.filter((r) => r.trigger.type === 'theme' && r.trigger.theme === theme))
}

export function takeCatchUp(now = Date.now()): ScheduleRule[] {
  const due = dueRules(now)
  noteTick(now)
  return due
}

/** Call after the playlist player resumed, so a rule that came due while closed (takeCatchUp) wins over it */
export function initSchedule(catchUp: readonly ScheduleRule[]): void {
  setBusyWallpaperSource('schedule', runningWallpaperIds)
  checkTheme()
  nativeTheme.on('updated', () => { void followTheme(0) })
  void runAll(catchUp)
  timer ??= setInterval(tick, TICK_MS)
}
