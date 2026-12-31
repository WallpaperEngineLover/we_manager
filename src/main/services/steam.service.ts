import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { app, utilityProcess, type BrowserWindow, type UtilityProcess } from 'electron'
import { WE_APP_ID, STANDALONE_APP_ID } from '@shared/constants'
import { IpcChannels } from '@shared/ipc-channels'
import type { DownloadProgressEvent, SubscriptionChange } from '@shared/types'
import { getSteamBlocked, getSteamIdentity } from './config.service'
import { t } from '../i18n'
import { encodeBigInts, decodeBigInts, type SteamHostResponse } from '../steam-host-protocol'
import { isFlatpak, isHostProcessRunning } from '../utils/flatpak'
import { serialQueue } from '../utils/concurrency'
import { sendToRenderer } from '../utils/notifyWindow'
import { workshopPageUrl } from '../utils/urlPolicy'

// Steam counts a connected process as a running game, so like WE's ui32.exe connect only while shown
let windowActive = false

// Steam not running is normal: warn once per cooldown
const RETRY_COOLDOWN_MS = 15000
let lastInitFailure = 0
let hasWarnedThisOutage = false

interface PendingRequest {
  proc: UtilityProcess
  resolve: (v: unknown) => void
  reject: (e: Error) => void
  progress?: (value: unknown) => void
}

let host: UtilityProcess | null = null
let hostReady: Promise<void> | null = null
let nextRequestId = 1
const pendingRequests = new Map<number, PendingRequest>()
let inFlight = 0
// a call of it never answered, but an upload was still running
let hungHost: UtilityProcess | null = null

// Steam on the host can drop a sandboxed process while its connection still looks fine: local calls go on
// answering, only one that waits for Steam's servers shows it. So only a new connection or such an answer counts
const SERVER_METHODS = new Set([
  'workshop.getAllItems',
  'workshop.getUserItems',
  'workshop.getItem',
  'workshop.getItems',
  'workshop.getUserVote',
  'workshop.voteItem',
  'workshop.addFavorite',
  'workshop.removeFavorite',
  'workshop.subscribe',
  'workshop.unsubscribe',
  'workshop.createItem',
  'uploadItem'
])
// they need Steam as well, but are only handed over: their answer looks the same when nobody is there
const HANDED_OVER_METHODS = new Set(['workshop.download', 'overlay.activateToWebPage', 'voteRaw', 'favoriteRaw', 'deleteItemRaw'])
// asked right before a call to the servers: the old connection would answer for the account or state from before,
// while the call itself goes over the new one
const ASKED_FIRST_METHODS = new Set(['localplayer.getSteamId', 'isOnline'])
const FLATPAK_IDLE_MS = 1000
let lastProvenAt = 0
const localAnswers = new Set<Promise<unknown>>()
let draining: Promise<void> | null = null

const STEAM_PID_FILES = [
  path.join(os.homedir(), '.steam', 'steam.pid'),
  path.join(os.homedir(), '.var', 'app', 'com.valvesoftware.Steam', '.steam', 'steam.pid')
]
const PROCESS_CHECK_TTL_MS = 5000
let processCheck = { at: 0, alive: false }

function isSteamPid(pid: number | string): boolean {
  try {
    return fs.readFileSync(`/proc/${pid}/comm`, 'utf8').trim() === 'steam'
  } catch {
    return false
  }
}

function pidFromFile(file: string): number {
  try {
    return Number(fs.readFileSync(file, 'utf8').trim())
  } catch {
    return 0
  }
}

// Flatpak Steam's pid is from its own namespace, hence the /proc scan
function findSteamProcess(): boolean {
  try {
    if (isFlatpak()) return isHostProcessRunning('steam')
    if (STEAM_PID_FILES.map(pidFromFile).some((pid) => pid > 0 && isSteamPid(pid))) return true
    return fs.readdirSync('/proc').some((entry) => /^\d+$/.test(entry) && isSteamPid(entry))
  } catch {
    return false
  }
}

function steamProcessAlive(): boolean {
  if (Date.now() - processCheck.at < PROCESS_CHECK_TTL_MS) return processCheck.alive
  const alive = findSteamProcess()
  processCheck = { at: Date.now(), alive }
  return alive
}

function stopHost(): void {
  host?.kill()
  host = null
  hostReady = null
  hungHost = null
}

app.on('will-quit', stopHost)

export function bindSteamToWindow(win: BrowserWindow): void {
  const update = (): void => {
    const active = !win.isDestroyed() && win.isVisible() && !win.isMinimized()
    if (active === windowActive) return
    windowActive = active
    // steamCall() disconnects after the last running call
    if (!active && host && inFlight === 0) {
      console.log('[Steam] Window hidden, disconnecting')
      stopHost()
    }
  }
  win.on('show', update)
  win.on('hide', update)
  win.on('minimize', update)
  win.on('restore', update)
  win.on('closed', update)
  update()
}

export function applySteamBlock(): void {
  if (!getSteamBlocked() || !host) return
  console.log('[Steam] Blocked in the settings, disconnecting')
  stopHost()
}

export function isSteamAllowed(): boolean {
  return windowActive && !getSteamBlocked()
}

// steamworks.js calls have no timeout, a hung one would hold the connection
const REQUEST_TIMEOUT_MS = 60 * 1000

// a call that reports progress (an upload) is only dead when it stops reporting
const PROGRESS_IDLE_TIMEOUT_MS = 2 * 60 * 1000

function uploadRunning(proc: UtilityProcess): boolean {
  return [...pendingRequests.values()].some((pending) => pending.proc === proc && pending.progress)
}

function send(proc: UtilityProcess, method: string, args: unknown[], onProgress?: (value: unknown) => void): Promise<unknown> {
  const id = nextRequestId++
  return new Promise((resolve, reject) => {
    const limit = onProgress ? PROGRESS_IDLE_TIMEOUT_MS : REQUEST_TIMEOUT_MS
    const expire = (): void => {
      pendingRequests.delete(id)
      reject(new Error(`Steam ${method} timed out`))
      if (host !== proc) return
      if (uploadRunning(proc)) hungHost = proc
      else stopHost()
    }
    let timer = setTimeout(expire, limit)
    pendingRequests.set(id, {
      proc,
      resolve: (v) => {
        clearTimeout(timer)
        resolve(v)
      },
      reject: (e) => {
        clearTimeout(timer)
        reject(e)
      },
      progress: onProgress
        ? (value) => {
            clearTimeout(timer)
            timer = setTimeout(expire, limit)
            onProgress(value)
          }
        : undefined
    })
    proc.postMessage(encodeBigInts({ id, method, args }))
  })
}

function startHost(): Promise<void> {
  const proc = utilityProcess.fork(path.join(__dirname, 'steam-host.js'), [], {
    serviceName: 'we-manager-steam',
    stdio: 'inherit'
  })
  host = proc
  proc.on('message', (data) => {
    const res = decodeBigInts(data) as SteamHostResponse
    const pending = pendingRequests.get(res.id)
    if (!pending) return
    if (res.progress !== undefined) {
      pending.progress?.(res.progress)
      return
    }
    pendingRequests.delete(res.id)
    if (res.error !== undefined) pending.reject(new Error(res.error))
    else pending.resolve(res.result)
  })
  proc.on('exit', (code) => {
    if (host === proc) {
      host = null
      hostReady = null
    }
    // a new host can be up already, its requests are still being answered
    for (const [id, pending] of pendingRequests) {
      if (pending.proc !== proc) continue
      pendingRequests.delete(id)
      pending.reject(new Error(`Steam host exited (code ${code})`))
    }
  })

  const appId = getSteamIdentity() === 'standalone' ? STANDALONE_APP_ID : WE_APP_ID
  return send(proc, 'init', [appId]).then(
    () => {
      hasWarnedThisOutage = false
      lastProvenAt = Date.now()
      console.log(`[Steam] Connected (app id ${appId})`)
    },
    (err) => {
      if (host === proc) stopHost()
      lastInitFailure = Date.now()
      if (!hasWarnedThisOutage) {
        hasWarnedThisOutage = true
        console.warn('[Steam] Init failed (Steam may not be running):', err instanceof Error ? err.message : err)
      }
      throw err
    }
  )
}

function assertSteamUsable(): void {
  if (getSteamBlocked()) throw new Error(t('steam.blocked'))
  if (!windowActive) throw new Error('Steam is only used while the window is open')
  if (!isSteamRunning()) throw new Error('Steam not running')
}

export async function whenHostReady(): Promise<void> {
  if (draining) await draining
  assertSteamUsable()
  hostReady ??= startHost()
  await hostReady
}

export async function steamCall<T>(method: string, ...args: unknown[]): Promise<T> {
  return steamRequest<T>(method, args)
}

function isConnectionStale(): boolean {
  if (!host || !isFlatpak() || pendingRequests.size > localAnswers.size) return false
  // a clock that was set back leaves the last answer in the future
  return Math.abs(Date.now() - lastProvenAt) >= FLATPAK_IDLE_MS
}

// reconnecting right away would take the answers of the local calls with it
async function localCallsDone(): Promise<void> {
  while (localAnswers.size > 0 && isConnectionStale()) await Promise.allSettled(localAnswers)
}

export async function steamRequest<T>(method: string, args: unknown[], onProgress?: (value: unknown) => void): Promise<T> {
  assertSteamUsable()
  const waitsForServer = SERVER_METHODS.has(method)
  const needsSteam = waitsForServer || HANDED_OVER_METHODS.has(method) || ASKED_FIRST_METHODS.has(method)
  inFlight++
  try {
    // new calls wait too, workers that keep asking would never leave a gap
    if (draining) await draining
    if (needsSteam && localAnswers.size > 0 && isConnectionStale()) {
      draining = localCallsDone()
      await draining
      draining = null
    }
    if (getSteamBlocked()) throw new Error(t('steam.blocked'))
    if (needsSteam && localAnswers.size === 0 && isConnectionStale()) {
      console.log('[Steam] Reconnecting, the connection was idle')
      stopHost()
    }
    hostReady ??= startHost()
    await hostReady
    const answer = send(host!, method, args, onProgress) as Promise<T>
    if (!needsSteam && !onProgress) {
      const done = () => localAnswers.delete(answer)
      localAnswers.add(answer)
      void answer.then(done, done)
    }
    const result = await answer
    if (waitsForServer) lastProvenAt = Date.now()
    return result
  } finally {
    inFlight--
    if (host && host === hungHost && !uploadRunning(host)) stopHost()
    if (inFlight === 0 && host && !windowActive) {
      console.log('[Steam] Window hidden, disconnecting')
      stopHost()
    }
  }
}

export function isSteamRunning(): boolean {
  if (!isSteamAllowed()) return false
  if (Date.now() - lastInitFailure < RETRY_COOLDOWN_MS) return false
  return steamProcessAlive()
}

export function isSteamClientRunning(): boolean {
  processCheck = { at: 0, alive: false }
  return steamProcessAlive()
}

export async function getLocalAccountId(): Promise<number> {
  const id = await steamCall<{ accountId: number }>('localplayer.getSteamId')
  return id.accountId
}

// ISteamUGC::DeleteItem is not bound in steamworks.js, the Steam host calls it through the flat C API (like the votes)
export async function deleteWorkshopItemRaw(itemId: bigint): Promise<void> {
  await steamCall<bigint>('deleteItemRaw', itemId)
}

export function workshopCall<T>(method: string, ...args: unknown[]): Promise<T> {
  return steamCall<T>(`workshop.${method}`, ...args)
}

function reportSubscription(itemId: bigint, subscribed: boolean): void {
  const change: SubscriptionChange = { id: itemId.toString(), subscribed }
  sendToRenderer(IpcChannels.EVENT_SUBSCRIPTION_CHANGED, change)
}

export async function subscribeToItem(itemId: bigint): Promise<void> {
  await steamCall('workshop.subscribe', itemId)
  reportSubscription(itemId, true)
}

// subscribing doesn't reliably start a download, no-op when already there
export async function downloadItem(itemId: bigint): Promise<boolean> {
  try {
    return await steamCall<boolean>('workshop.download', itemId, true)
  } catch {
    return false
  }
}

// Steam drops overlapping workshop calls, so unsubscribes go one after another
const inUnsubscribeQueue = serialQueue()

export function unsubscribeFromItem(itemId: bigint): Promise<void> {
  return inUnsubscribeQueue(async () => {
    await steamCall('workshop.unsubscribe', itemId)
    reportSubscription(itemId, false)
  })
}

export function isSteamOnline(): Promise<boolean> {
  return steamCall<boolean>('isOnline')
}

export async function openWorkshopItemOverlay(itemId: bigint): Promise<void> {
  await steamCall('overlay.activateToWebPage', workshopPageUrl(itemId))
}

export async function getSubscribedItems(): Promise<string[]> {
  return (await workshopCall<bigint[]>('getSubscribedItems')).map((id) => id.toString())
}

export async function getDownloadInfo(itemId: bigint): Promise<DownloadProgressEvent | null> {
  try {
    const info = await workshopCall<{ current: bigint; total: bigint } | null>('downloadInfo', itemId)
    if (!info) return null
    const bytesTotal = Number(info.total)
    const bytesDownloaded = Number(info.current)
    return {
      itemId: itemId.toString(),
      bytesDownloaded,
      bytesTotal,
      percentage: bytesTotal > 0 ? Math.round((bytesDownloaded / bytesTotal) * 100) : 0,
      status: 'downloading'
    }
  } catch {
    return null
  }
}

export async function getInstallInfo(itemId: bigint): Promise<{ folder: string; sizeOnDisk: number } | null> {
  try {
    const info = await workshopCall<{ folder: string; sizeOnDisk: bigint } | null>('installInfo', itemId)
    if (!info) return null
    return { folder: info.folder, sizeOnDisk: Number(info.sizeOnDisk) }
  } catch {
    return null
  }
}

export function fetchItemState(itemId: bigint): Promise<number> {
  return workshopCall<number>('state', itemId)
}

export async function getItemState(itemId: bigint): Promise<number> {
  try {
    return await fetchItemState(itemId)
  } catch {
    return 0
  }
}

export const ITEM_STATE_SUBSCRIBED = 1
export const ITEM_STATE_INSTALLED = 4
export const ITEM_STATE_NEEDS_UPDATE = 8
export const ITEM_STATE_DOWNLOADING = 16
export const ITEM_STATE_DOWNLOAD_PENDING = 32

function isStuckNeverDownloaded(state: number): boolean {
  const installed = (state & ITEM_STATE_INSTALLED) !== 0
  const inProgress = (state & (ITEM_STATE_DOWNLOADING | ITEM_STATE_DOWNLOAD_PENDING | ITEM_STATE_NEEDS_UPDATE)) !== 0
  return !installed && !inProgress
}

export async function isItemStuckNeverDownloaded(itemId: bigint): Promise<boolean> {
  return isStuckNeverDownloaded(await getItemState(itemId))
}

export async function isItemDownloading(itemId: bigint): Promise<boolean> {
  const state = await getItemState(itemId)
  return (state & (ITEM_STATE_DOWNLOADING | ITEM_STATE_DOWNLOAD_PENDING)) !== 0
}

// NeedsUpdate and not downloading = Steam gave up; never-downloaded counts as downloading
export async function getItemDownloadStatus(itemId: bigint): Promise<{ downloading: boolean; failed: boolean }> {
  const state = await getItemState(itemId)
  const downloading =
    (state & (ITEM_STATE_DOWNLOADING | ITEM_STATE_DOWNLOAD_PENDING)) !== 0 || isStuckNeverDownloaded(state)
  const failed = !downloading && (state & ITEM_STATE_NEEDS_UPDATE) !== 0
  return { downloading, failed }
}

export { getAuthorInfo } from './steam-author'
export * from './steam-votes'
