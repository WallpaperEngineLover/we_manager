import { randomUUID } from 'crypto'
import fs from 'fs'
import { IpcChannels } from '@shared/ipc-channels'
import type { AppRule, ScreenAction } from '@shared/types'
import {
  noteShown,
  popLayers,
  pushLayer,
  stepAppRules,
  type Observation,
  type RuleStates,
  type ScreenLayers
} from '@shared/appRules'
import { openStore } from '../utils/safeStore'
import { upsertById } from '../utils/collections'
import { listProcessNames } from '../utils/processes'
import { isAudioPlaying } from '../utils/audio-activity'
import { hostPidOf, isFlatpak } from '../utils/flatpak'
import { instanceDrawingOn } from '../utils/instanceCover'
import { getRunningInstances, isLweRunning } from './lwe-instances'
import { captureScreens, getProfiles } from './profile.service'
import { getAllPlaylists, getPlaylist } from './playlist.service'
import { getPlaybackStates } from './playlist-player.service'
import { convertWeAppRules } from '@shared/weAppRules'
import { getWallpaper } from './library.service'
import { actionScreens, runAction, runScreenAction } from './rule-actions.service'
import { sendToRenderer } from '../utils/notifyWindow'
import { isInsideDir } from '../utils/contained'
import { parseProjectText } from '../utils/projectJson'
import { isNumberedCopy } from '@shared/playlistFile'
import { weAppRules } from '@shared/weConfig'
import { workshopIdOf } from './library-match'

interface AppRuleStore {
  rules: AppRule[]
  /** what each screen showed before the rules that are on it, so a restart does not forget where to go back to */
  layers: ScreenLayers<ScreenAction>
  active: string[]
}

const store = openStore<AppRuleStore>({
  name: 'app-rules',
  defaults: { rules: [], layers: {}, active: [] }
})

// every check inside a Flatpak is a round trip through flatpak-spawn to the host
const TICK_MS = isFlatpak() ? 5000 : 2000
const MAX_RESTORE_ATTEMPTS = 3

let timer: ReturnType<typeof setInterval> | null = null
const activeAtClose = store.get('active')
let states: RuleStates = Object.fromEntries(activeAtClose.map((id) => [id, { active: true, unmetSince: null }]))
let ticking = false
let rulesCache: AppRule[] = store.get('rules')
let savedActive = activeAtClose.join()
let layersCache = store.get('layers')

function setLayers(layers: ScreenLayers<ScreenAction>): void {
  layersCache = layers
  store.set('layers', layers)
}

let resumePending = new Set(activeAtClose)
const restoreAttempts = new Map<string, number>()
const reapply = new Set<string>()

export function getAppRules(): AppRule[] {
  return rulesCache
}

function setRules(rules: AppRule[]): void {
  rulesCache = rules
  store.set('rules', rules)
  syncTimer()
}

export function saveAppRule(rule: Omit<AppRule, 'id'> & { id?: string }): AppRule {
  const saved: AppRule = { ...rule, id: rule.id ?? randomUUID() }
  const old = rulesCache.find((r) => r.id === saved.id)
  if (old && states[saved.id]?.active && (!sameAction(old, saved) || old.revert !== saved.revert)) reapply.add(saved.id)
  setRules(upsertById(rulesCache, saved))
  return saved
}

function sameAction(a: AppRule, b: AppRule): boolean {
  return a.screen === b.screen && JSON.stringify(a.action) === JSON.stringify(b.action)
}

export function importWEAppRules(
  configPath: string,
  playlistIds: ReadonlyMap<string, string> = new Map(),
  only?: AppRule['action']['type']
): { imported: number; skipped: number } {
  let raw: unknown[]
  try {
    raw = weAppRules(parseProjectText(fs.readFileSync(configPath, 'utf8')))
  } catch {
    return { imported: 0, skipped: 0 }
  }

  const playlists = getAllPlaylists()
  const profiles = getProfiles()
  const weNames = new Map<string, string>()
  const { rules, skipped } = convertWeAppRules(
    raw,
    {
      wallpaperIdFromPath: (file) => {
        const id = workshopIdOf({ file })
        return id !== undefined && getWallpaper(id) ? id : undefined
      },
      playlistIdByName: (name) => {
        const id = playlistIds.get(name) ?? playlists.find((p) => p.title === name)?.id
        if (id) weNames.set(id, name)
        return id
      },
      profileIdByName: (name) => profiles.find((p) => p.name === name)?.id
    },
    '*'
  )

  const key = (rule: Omit<AppRule, 'id'>): string => JSON.stringify([rule.condition, rule.action, rule.screen])
  const known = new Set(rulesCache.map(key))
  const titles = new Map(playlists.map((p) => [p.id, p.title]))
  let imported = 0
  let kept = 0
  for (const rule of rules) {
    if (only && rule.action.type !== only) continue
    if (known.has(key(rule))) continue
    known.add(key(rule))
    if (rule.action.type !== 'playlist') {
      saveAppRule(rule)
      imported++
      continue
    }
    const weImport = { name: weNames.get(rule.action.playlistId) ?? '', playlistId: rule.action.playlistId }
    const rivals = rulesForPlaylist(rule, weImport.name, titles)
    // a playlist imported again gets a number, the rule an import made for it follows unless the user changed what it loads
    const earlier = rivals.find((r) => r.action.type === 'playlist' && r.weImport?.playlistId === r.action.playlistId)
    if (earlier) {
      saveAppRule({ ...earlier, action: rule.action, weImport })
    } else if (rivals.length > 0) {
      kept++
    } else {
      saveAppRule({ ...rule, weImport })
      imported++
    }
  }
  return { imported, skipped: skipped.length + kept }
}

function rulesForPlaylist(rule: Omit<AppRule, 'id'>, name: string, titles: ReadonlyMap<string, string>): AppRule[] {
  const when = JSON.stringify([rule.condition, rule.screen])
  return rulesCache.filter(
    (r) =>
      r.action.type === 'playlist' &&
      JSON.stringify([r.condition, r.screen]) === when &&
      (r.weImport?.name === name || isNumberedCopy(titles.get(r.action.playlistId) ?? '', name))
  )
}

export function deleteAppRule(id: string): void {
  setRules(rulesCache.filter((r) => r.id !== id))
}

export function getActiveRuleIds(): string[] {
  return Object.entries(states)
    .filter(([, state]) => state.active)
    .map(([id]) => id)
}

const HOST_PID_RETRY_MS = 60_000
const HOST_PID_RETRY_MAX_MS = 15 * 60_000

let ownHostPid: number | undefined
let ownHostPidLookup: Promise<void> | null = null
let ownHostPidFailures = 0
let ownHostPidRetryAt = 0

/**
 * The first answer is waited for, until it is there the app's own sound would count as another app's.
 * Only a found pid is kept. A failed lookup is tried again in the background, less often each time: it scans
 * the processes of the host, takes up to 10 s, and the checks must not wait for it
 */
async function findOwnHostPid(): Promise<void> {
  if (!isFlatpak() || ownHostPid !== undefined || ownHostPidLookup || Date.now() < ownHostPidRetryAt) return

  const first = ownHostPidFailures === 0
  ownHostPidLookup = hostPidOf(process.pid).then((pid) => {
    ownHostPid = pid
    ownHostPidLookup = null
    if (pid === undefined) {
      ownHostPidRetryAt = Date.now() + Math.min(HOST_PID_RETRY_MS * 2 ** ownHostPidFailures, HOST_PID_RETRY_MAX_MS)
      ownHostPidFailures++
    }
  })
  if (first) await ownHostPidLookup
}

async function observe(rules: AppRule[]): Promise<Observation> {
  const enabled = rules.filter((r) => r.enabled)
  const processes = enabled.some((r) => r.condition.type === 'process') ? await listProcessNames() : new Set<string>()
  let audioPlaying = false
  if (enabled.some((r) => r.condition.type === 'audio')) {
    await findOwnHostPid()
    const owners = new Set([process.pid, ...getRunningInstances().flatMap((i) => (i.hostPid === null ? [i.pid] : [i.pid, i.hostPid]))])
    if (ownHostPid !== undefined) owners.add(ownHostPid)
    audioPlaying = await isAudioPlaying(owners)
  }
  return { processes, audioPlaying }
}

function notify(name: string, state: 'started' | 'ended' | 'restoreFailed' | 'failed'): void {
  sendToRenderer(IpcChannels.EVENT_APP_RULE, { name, state })
}

// a playlist is the same wherever it is, and paused or not
const sameThing = (a: ScreenAction, b: ScreenAction): boolean =>
  a.type === b.type &&
  (a.type === 'playlist' ? a.playlistId === (b as typeof a).playlistId : a.type === 'stop' || a.wallpaperId === (b as typeof a).wallpaperId)

// a group is not put over a screen that got something else meanwhile
function besideOthers(action: ScreenAction, restored: string[]): ScreenAction {
  if (action.type !== 'span') return action
  const others = captureScreens(action.screens.filter((screen) => !restored.includes(screen)))
  return Object.values(others).some(({ type }) => type !== 'stop') ? { type: 'wallpaper', wallpaperId: action.wallpaperId } : action
}

async function restoreScreens(restore: Record<string, ScreenAction>): Promise<string[]> {
  const failed: string[] = []
  for (const [screen, action] of Object.entries(restore)) {
    try {
      await runScreenAction(besideOthers(action, Object.keys(restore)), screen)
    } catch (err) {
      console.error(`[AppRules] going back on ${screen} failed:`, err)
      failed.push(screen)
    }
  }
  return failed
}

// an action that fails may have stopped the playlist or the engine already
async function undoFailed(id: string): Promise<void> {
  const { layers, restore } = popLayers(layersCache, id)
  setLayers(layers)
  const now = captureScreens(Object.keys(restore))
  const lost = Object.entries(restore).filter(
    ([screen, action]) => !sameThing(now[screen], action) || (action.type !== 'stop' && !isLweRunning(screen))
  )
  await restoreScreens(Object.fromEntries(lost))
}

// not what is there now, a pick can have come in while the rule was starting
function whatItShows({ action }: AppRule, screens: string[]): Record<string, ScreenAction> {
  return action.type === 'profile' ? captureScreens(screens) : Object.fromEntries(screens.map((screen) => [screen, action]))
}

async function fire(rule: AppRule): Promise<void> {
  console.log(`[AppRules] "${rule.name}" started`)
  if (rule.revert) {
    try {
      const screens = actionScreens(rule.action, rule.screen)
      const before = captureScreens(screens)
      let layers = layersCache
      for (const screen of screens) {
        if (layers[screen]?.some((entry) => entry.ruleId === rule.id)) continue
        layers = pushLayer(layers, screen, rule.id, before[screen])
      }
      setLayers(layers)
    } catch (err) {
      console.error(`[AppRules] could not remember what "${rule.name}" replaces:`, err)
    }
  }

  try {
    await runAction(rule.action, rule.screen)
  } catch (err) {
    console.error(`[AppRules] "${rule.name}" failed:`, err)
    if (rule.revert) await undoFailed(rule.id)
    notify(rule.name, 'failed')
    return
  }
  if (rule.revert) setLayers(noteShown(layersCache, rule.id, whatItShows(rule, Object.keys(layersCache))))
  notify(rule.name, 'started')
}

function showsRuleWallpaper(action: AppRule['action'], screen: string): boolean {
  if (action.type !== 'wallpaper') return true
  const dir = getWallpaper(action.wallpaperId)?.localPath
  if (!dir) return true
  const shown = instanceDrawingOn(getRunningInstances(), screen)
  if (!shown) return false
  return isInsideDir(dir, shown.wallpaperPath, true)
}

async function resumeAfterRestart(rule: AppRule): Promise<void> {
  const screens = actionScreens(rule.action, rule.screen)
  if (screens.every((screen) => isLweRunning(screen) && showsRuleWallpaper(rule.action, screen))) return
  console.log(`[AppRules] "${rule.name}" was active at the last close and still holds`)
  await runAction(rule.action, rule.screen)
}

// a screen that is empty may only have crashed
const isOrWas = (now: ScreenAction, shown: ScreenAction): boolean => now.type === 'stop' || sameThing(now, shown)

// with playlists not resumed after a restart nothing but the last item is left of one
function leftByPlaylist(now: ScreenAction, shown: ScreenAction, screen: string): boolean {
  if (shown.type !== 'playlist' || now.type !== 'wallpaper') return false
  if (getPlaybackStates().some((state) => state.screen === screen && state.playlistId)) return false
  return !!getPlaylist(shown.playlistId)?.items.some((item) => item.wallpaperId === now.wallpaperId)
}

// something picked or scheduled while the rule held the screen stays
function takenSince(screens: string[], id: string): string[] {
  const now = captureScreens(screens)
  return screens.filter((screen) => {
    const shown = layersCache[screen]?.find((entry) => entry.ruleId === id)?.shown
    return !!shown && !isOrWas(now[screen], shown) && !leftByPlaylist(now[screen], shown, screen)
  })
}

async function release(id: string): Promise<void> {
  console.log(`[AppRules] rule ${id} ended`)
  const before = layersCache
  const { layers, restore } = popLayers(before, id, isOrWas)
  for (const screen of takenSince(Object.keys(restore), id)) delete restore[screen]
  const failed = await restoreScreens(restore)

  const attempts = (restoreAttempts.get(id) ?? 0) + 1
  let kept = layers
  if (failed.length > 0 && attempts < MAX_RESTORE_ATTEMPTS) {
    for (const screen of failed) kept = { ...kept, [screen]: before[screen] }
    restoreAttempts.set(id, attempts)
  } else {
    restoreAttempts.delete(id)
    const name = rulesCache.find((r) => r.id === id)?.name
    if (name && Object.keys(restore).length > 0) notify(name, failed.length > 0 ? 'restoreFailed' : 'ended')
  }
  setLayers(kept)
}

function endedRulesWithLayers(): string[] {
  const ids = new Set<string>()
  for (const entries of Object.values(layersCache)) {
    for (const entry of entries) {
      if (!states[entry.ruleId]?.active) ids.add(entry.ruleId)
    }
  }
  return [...ids]
}

async function guarded(label: string, work: () => Promise<void>): Promise<void> {
  try {
    await work()
  } catch (err) {
    console.error(`[AppRules] ${label} failed:`, err)
  }
}

async function tick(): Promise<void> {
  if (ticking) return
  ticking = true
  try {
    for (const id of reapply) {
      reapply.delete(id)
      delete states[id]
      await guarded(`ending ${id}`, () => release(id))
    }
    const result = stepAppRules(states, rulesCache, await observe(rulesCache), Date.now())
    states = result.next

    for (const id of result.deactivate) await guarded(`ending ${id}`, () => release(id))
    for (const id of endedRulesWithLayers()) {
      if (!result.deactivate.includes(id)) await guarded(`going back for ${id}`, () => release(id))
    }
    for (const rule of result.activate) await guarded(`starting "${rule.name}"`, () => fire(rule))

    if (resumePending.size > 0) {
      const pending = rulesCache.filter((rule) => resumePending.has(rule.id) && states[rule.id]?.active && states[rule.id].unmetSince === null)
      resumePending = new Set()
      for (const rule of pending) await guarded(`resuming "${rule.name}"`, () => resumeAfterRestart(rule))
    }

    const active = getActiveRuleIds().join()
    if (active !== savedActive) {
      savedActive = active
      store.set('active', getActiveRuleIds())
    }
  } catch (err) {
    console.error('[AppRules] check failed:', err)
  } finally {
    ticking = false
    syncTimer()
  }
}

function needsTimer(): boolean {
  return rulesCache.some((rule) => rule.enabled) || Object.keys(states).length > 0 || Object.keys(layersCache).length > 0
}

function syncTimer(): void {
  if (needsTimer()) {
    timer ??= setInterval(() => void tick(), TICK_MS)
  } else if (timer) {
    clearInterval(timer)
    timer = null
  }
}

export function initAppRules(): void {
  void tick()
  syncTimer()
}
