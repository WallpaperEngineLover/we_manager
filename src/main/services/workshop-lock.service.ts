import * as fs from 'fs'
import * as path from 'path'
import { IpcChannels } from '@shared/ipc-channels'
import type { WorkshopLockKind, WorkshopLockPending, WorkshopLockState } from '@shared/types'
import {
  getSteamIdentity,
  getWorkshopLockEnabled,
  getWorkshopLockedPath,
  setWorkshopLockEnabled,
  setWorkshopLockedPath
} from './config.service'
import { getSubscribedItems, isSteamRunning } from './steam.service'
import { getWallpaper } from './library.service'
import { restoreRepairStashes } from './workshop-verify.service'
import { exists } from '../utils/fsutil'
import { isWorkshopId } from '../utils/localLibrary'
import { getWorkshopPath } from '../utils/paths'
import { findForeignEntry, isTreeLocked, setTreeWritable, type TreeResult } from '../utils/workshopLock'
import { isWorkshopLocked, setLockedRoot, setLockedRoots } from '../utils/workshopLockState'
import { t } from '../i18n'
import { getMainWindow, sendToRenderer } from '../utils/notifyWindow'
import { serialQueue } from '../utils/concurrency'
import { errorText } from '@shared/ipcError'

export type SubscribedList = () => Promise<string[]>

export interface ResumeHandlers {
  subscribe: (itemId: string, subscribed: SubscribedList) => Promise<void>
  unsubscribe: (itemId: string, subscribed: SubscribedList, lastTry?: boolean) => Promise<boolean | void>
  rescan?: () => Promise<unknown>
  itemWorkRunning?: () => boolean
}

// root ignores mode bits, and Steam does not run as root
const SUPPORTED = process.platform !== 'win32' && process.getuid?.() !== 0

let lockedPath: string | null = null
let busy = false
let error: string | null = null
let pending: (WorkshopLockPending & { dismissed?: true })[] = []
let resume: ResumeHandlers | null = null

let baseline: { missing: Set<string>; leftover: Set<string> } | null = null

const serialized = serialQueue()

export function getWorkshopLockState(): WorkshopLockState {
  return {
    supported: SUPPORTED,
    enabled: SUPPORTED && getWorkshopLockEnabled(),
    locked: isWorkshopLocked(),
    busy,
    path: lockedPath ?? getWorkshopPath(),
    error,
    pending: pending.filter((p) => !p.dismissed)
  }
}

let emitTimer: ReturnType<typeof setTimeout> | null = null

function emit(): void {
  if (emitTimer) {
    clearTimeout(emitTimer)
    emitTimer = null
  }
  if (getMainWindow()) sendToRenderer(IpcChannels.EVENT_WORKSHOP_LOCK, getWorkshopLockState())
}

function emitSoon(): void {
  emitTimer ??= setTimeout(emit, 100)
}

export function setResumeHandlers(handlers: ResumeHandlers): void {
  resume = handlers
}

function notLocked(message: string): void {
  lockedPath = null
  setLockedRoot(null)
  error = message
  emit()
}

function failureText(result: TreeResult): string {
  const more = result.failed > 1 ? ` (+${result.failed - 1})` : ''
  return `${result.firstError ?? ''}${more}`
}

// a workshop folder that belongs to another user (root after a sudo run) keeps its mode, the items in it are still locked
async function heldWithoutRoot(target: string, result: TreeResult, lockedBefore: boolean): Promise<boolean> {
  if (!result.rootRefused) return false
  if (result.changed > 0 || lockedBefore) return true
  return fs.promises.access(target, fs.constants.W_OK).then(() => false, () => true)
}

async function lock(startup = false): Promise<void> {
  const target = getWorkshopPath()
  if (lockedPath && path.resolve(lockedPath) !== path.resolve(target)) {
    setLockedRoots([lockedPath, target])
    await unlock()
    setLockedRoot(target)
  }
  if (!(await exists(target))) {
    notLocked(t('workshopLock.missingFolder', { path: target }))
    return
  }
  let foreign: string | null
  try {
    foreign = await findForeignEntry(target)
  } catch (err) {
    notLocked(t('workshopLock.failed', { error: errorText(err) }))
    return
  }
  if (foreign) {
    // a wrong folder (the Steam root, a home folder) would lose its owner write bits for good
    notLocked(t('workshopLock.notWorkshop', { path: target, entry: foreign }))
    return
  }
  // root is changed last, so a read-only root with our marker means the earlier lock covered the whole tree
  const lockedBefore = ownsLock(target)
  const finished = startup && lockedBefore && (await isTreeLocked(target))
  busy = true
  error = null
  lockedPath = target
  setLockedRoot(target)
  setWorkshopLockedPath(target)
  baseline = null
  emit()

  const result: TreeResult = finished ? { changed: 0, failed: 0 } : await setTreeWritable(target, false)
  if (!(await isTreeLocked(target)) && !(await heldWithoutRoot(target, result, lockedBefore))) {
    const rollback = await setTreeWritable(target, true)
    if (rollback.failed === 0) setWorkshopLockedPath('')
    lockedPath = null
    setLockedRoot(null)
    error = t('workshopLock.failed', { error: result.firstError ?? target })
  } else if (result.failed > 0) {
    error = t('workshopLock.partial', { error: failureText(result) })
  }
  busy = false
  console.log(`[WorkshopLock] Locked ${target}: ${result.changed} changed, ${result.failed} failed`)
  emit()
  void checkSteamChanges().catch((err: unknown) => { console.warn('[WorkshopLock] Steam check failed:', err) })
}

function ownsLock(folder: string): boolean {
  const marked = getWorkshopLockedPath()
  return !!marked && path.resolve(marked) === path.resolve(folder)
}

async function unlock(): Promise<void> {
  let target = lockedPath
  if (!target) {
    setLockedRoot(null)
    error = null
    const current = getWorkshopPath()
    if (!SUPPORTED || !(ownsLock(current) || (await isTreeLocked(current)))) return
    target = current
  }
  busy = true
  baseline = null
  emit()

  const result = await setTreeWritable(target, true)
  setLockedRoot(null)
  busy = false
  lockedPath = null
  if (result.failed === 0) setWorkshopLockedPath('')
  error = result.failed > 0 ? t('workshopLock.partialUnlock', { error: failureText(result) }) : null
  console.log(`[WorkshopLock] Unlocked ${target}: ${result.changed} changed, ${result.failed} failed`)
  emit()
}

export function lockWorkshop(startup = false): Promise<WorkshopLockState> {
  return serialized(async () => {
    if (SUPPORTED) {
      await lock(startup)
      if (!isWorkshopLocked() && pending.length > 0) await carryOutPending()
    }
    return getWorkshopLockState()
  })
}

const MAX_REPLAY_ATTEMPTS = 3

let unfinished: { item: WorkshopLockPending; attempts: number }[] = []

async function replay(items: { item: WorkshopLockPending; attempts: number }[], when: string): Promise<void> {
  let rescan = false
  let list: Promise<string[]> | undefined
  const subscribed: SubscribedList = () => (list ??= getSubscribedItems())
  for (const entry of items) {
    const { item } = entry
    try {
      if (item.kind === 'subscribe') await resume?.subscribe(item.itemId, subscribed)
      else if (item.kind === 'unsubscribe' && item.origin === 'app' && (await resume?.unsubscribe(item.itemId, subscribed, entry.attempts + 1 >= MAX_REPLAY_ATTEMPTS))) rescan = true
    } catch (err) {
      const attempts = entry.attempts + 1
      if (attempts < MAX_REPLAY_ATTEMPTS) {
        unfinished.push({ item, attempts })
        console.warn(`[WorkshopLock] Could not finish ${item.id}, trying again later:`, err)
      } else {
        console.warn(`[WorkshopLock] Gave up on ${item.id}:`, err)
      }
    }
  }
  if (rescan) await resume?.rescan?.().catch((err: unknown) => { console.warn(`[WorkshopLock] Scan after ${when} failed:`, err) })
}

export function retryUnfinished(): Promise<void> {
  return serialized(async () => {
    if (unfinished.length === 0 || lockedPath || busy || !isSteamRunning()) return
    const items = unfinished
    unfinished = []
    await replay(items, 'retrying')
    sendToRenderer(IpcChannels.EVENT_LIBRARY_CHANGED)
  })
}

async function carryOutPending(): Promise<void> {
  const waiting = pending
  pending = []
  emit()
  await replay(waiting.map((item) => ({ item, attempts: 0 })), 'unlocking')
  if (waiting.length > 0) sendToRenderer(IpcChannels.EVENT_LIBRARY_CHANGED)
}

export function unlockWorkshop(): Promise<WorkshopLockState> {
  return serialized(async () => {
    await unlock()
    await carryOutPending()
    return getWorkshopLockState()
  })
}

const BUSY_NOTICE_MS = 10_000
let busyTimer: ReturnType<typeof setTimeout> | null = null

function refuseWhileItemsAreBusy(): WorkshopLockState | null {
  if (!SUPPORTED || !resume?.itemWorkRunning?.()) return null
  const message = t('workshopLock.busy')
  error = message
  emit()
  if (busyTimer) clearTimeout(busyTimer)
  busyTimer = setTimeout(() => {
    busyTimer = null
    if (error !== message) return
    error = null
    emit()
  }, BUSY_NOTICE_MS)
  return getWorkshopLockState()
}

export function requestLock(): Promise<WorkshopLockState> {
  const refused = refuseWhileItemsAreBusy()
  return refused ? Promise.resolve(refused) : lockWorkshop()
}

export function setLockEnabled(enabled: boolean): Promise<WorkshopLockState> {
  if (enabled) {
    const refused = refuseWhileItemsAreBusy()
    if (refused) return Promise.resolve(refused)
  }
  setWorkshopLockEnabled(enabled)
  return enabled ? lockWorkshop() : unlockWorkshop()
}

export function dismissPending(id?: string): WorkshopLockState {
  for (const p of pending) if (!id || p.id === id) p.dismissed = true
  emit()
  return getWorkshopLockState()
}

export async function initWorkshopLock(): Promise<void> {
  if (!SUPPORTED) return
  if (!getWorkshopLockEnabled()) {
    // a folder we locked stays read-only after the option is lost (reset settings), but only one of ours
    if (ownsLock(getWorkshopPath())) {
      console.warn('[WorkshopLock] The option is off but the workshop folder is still locked, unlocking it')
      await unlockWorkshop()
    }
    return
  }
  setLockedRoot(getWorkshopPath())
  await restoreRepairStashes().catch(() => undefined)
  if (!getWorkshopLockEnabled()) return
  await lockWorkshop(true)
}

export async function onWorkshopPathChanged(): Promise<void> {
  if (!SUPPORTED) return
  if (getWorkshopLockEnabled()) await lockWorkshop()
  else if (lockedPath || ownsLock(getWorkshopPath())) await unlockWorkshop()
}

export function reportBlocked(kind: WorkshopLockKind, itemId: string, origin: 'app' | 'steam' = 'app'): void {
  if (!isWorkshopLocked()) return
  const id = `${kind}:${itemId}`
  if (origin === 'steam' && pending.some((p) => p.id === id && p.origin === 'app')) return
  const entry: WorkshopLockPending = { id, kind, itemId, title: getWallpaper(itemId)?.title || `#${itemId}`, origin }
  // the opposite change cancels the waiting one, replaying both in order would undo the later one
  const opposite = kind === 'subscribe' ? `unsubscribe:${itemId}` : kind === 'unsubscribe' ? `subscribe:${itemId}` : null
  pending = [...pending.filter((p) => p.id !== id && p.id !== opposite), entry]
  if (kind === 'subscribe') baseline?.missing.add(itemId)
  if (kind === 'unsubscribe') baseline?.leftover.add(itemId)
  emitSoon()
}

export function dropBlocked(kind: WorkshopLockKind, itemId: string): void {
  const id = `${kind}:${itemId}`
  if (!pending.some((p) => p.id === id)) return
  pending = pending.filter((p) => p.id !== id)
  emitSoon()
}

export async function checkSteamChanges(): Promise<void> {
  if (!lockedPath || busy || !isSteamRunning() || getSteamIdentity() !== 'wallpaper-engine') return
  const root = lockedPath
  let subscribed: string[]
  let folders: string[]
  try {
    const [items, entries] = await Promise.all([getSubscribedItems(), fs.promises.readdir(root, { withFileTypes: true })])
    subscribed = items
    folders = entries.filter((e) => (e.isDirectory() || e.isSymbolicLink()) && isWorkshopId(e.name)).map((e) => e.name)
  } catch {
    return
  }
  if (subscribed.length === 0 || lockedPath !== root || busy) return

  const subs = new Set(subscribed)
  const have = new Set(folders)
  const missing = new Set(subscribed.filter((id) => !have.has(id)))
  const leftover = new Set(folders.filter((id) => !subs.has(id)))
  const before = baseline
  baseline = { missing, leftover }

  const undone = pending.filter(
    (p) => p.origin === 'steam' && (p.kind === 'subscribe' ? !missing.has(p.itemId) : p.kind === 'unsubscribe' && !leftover.has(p.itemId))
  )
  if (undone.length > 0) {
    pending = pending.filter((p) => !undone.includes(p))
    emitSoon()
  }
  if (!before) return

  for (const id of missing) if (!before.missing.has(id)) reportBlocked('subscribe', id, 'steam')
  for (const id of leftover) if (!before.leftover.has(id)) reportBlocked('unsubscribe', id, 'steam')
}
