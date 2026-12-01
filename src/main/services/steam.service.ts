import { execFileSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { app, utilityProcess, type BrowserWindow, type UtilityProcess } from 'electron'
import { WE_APP_ID, STANDALONE_APP_ID } from '@shared/constants'
import type { DownloadProgressEvent } from '@shared/types'
import { getSteamIdentity } from './config.service'
import { encodeBigInts, decodeBigInts, type SteamHostResponse } from '../steam-host-protocol'
import { hostCommand, isFlatpak } from '../utils/flatpak'
import { serialQueue } from '../utils/concurrency'

// Steam counts a connected process as a running game, so like WE's ui32.exe connect only while shown
let windowActive = false

// Steam not running is normal: warn once per cooldown
const RETRY_COOLDOWN_MS = 15000
let lastInitFailure = 0
let hasWarnedThisOutage = false

let host: UtilityProcess | null = null
let hostReady: Promise<void> | null = null
let nextRequestId = 1
const pendingRequests = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; progress?: (value: unknown) => void }>()
let inFlight = 0

const STEAM_PID_FILES = [
  path.join(os.homedir(), '.steam', 'steam.pid'),
  path.join(os.homedir(), '.var', 'app', 'com.valvesoftware.Steam', '.steam', 'steam.pid')
]
const PROCESS_CHECK_TTL_MS = 5000
let processCheck = { at: 0, alive: false }

// Flatpak Steam's pid is from its own namespace, hence the /proc scan
function steamProcessAlive(): boolean {
  if (Date.now() - processCheck.at < PROCESS_CHECK_TTL_MS) return processCheck.alive
  if (isFlatpak()) {
    let hostAlive = false
    try {
      const [file, args] = hostCommand('pgrep', ['-x', 'steam'])
      execFileSync(file, args, { stdio: 'ignore', timeout: 5000 })
      hostAlive = true
    } catch {
      hostAlive = false
    }
    processCheck = { at: Date.now(), alive: hostAlive }
    return hostAlive
  }
  let alive = false
  for (const file of STEAM_PID_FILES) {
    try {
      const pid = Number(fs.readFileSync(file, 'utf8').trim())
      if (pid > 0 && fs.readFileSync(`/proc/${pid}/comm`, 'utf8').trim() === 'steam') {
        alive = true
        break
      }
    } catch {
      // no pid file or the process is gone
    }
  }
  if (!alive) {
    try {
      alive = fs.readdirSync('/proc').some((entry) => {
        if (!/^\d+$/.test(entry)) return false
        try {
          return fs.readFileSync(`/proc/${entry}/comm`, 'utf8').trim() === 'steam'
        } catch {
          return false
        }
      })
    } catch {
      alive = false
    }
  }
  processCheck = { at: Date.now(), alive }
  return alive
}

function stopHost(): void {
  host?.kill()
  host = null
  hostReady = null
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

export function isSteamAllowed(): boolean {
  return windowActive
}

// steamworks.js calls have no timeout, a hung one would hold the connection
const REQUEST_TIMEOUT_MS = 60 * 1000

// a call that reports progress (an upload) is only dead when it stops reporting
const PROGRESS_IDLE_TIMEOUT_MS = 2 * 60 * 1000

function send(proc: UtilityProcess, method: string, args: unknown[], onProgress?: (value: unknown) => void): Promise<unknown> {
  const id = nextRequestId++
  return new Promise((resolve, reject) => {
    const limit = onProgress ? PROGRESS_IDLE_TIMEOUT_MS : REQUEST_TIMEOUT_MS
    const expire = (): void => {
      pendingRequests.delete(id)
      reject(new Error(`Steam ${method} timed out`))
      if (host === proc) stopHost()
    }
    let timer = setTimeout(expire, limit)
    pendingRequests.set(id, {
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
    if (pendingRequests.size > 0) {
      const err = new Error(`Steam host exited (code ${code})`)
      for (const pending of pendingRequests.values()) pending.reject(err)
      pendingRequests.clear()
    }
  })

  const appId = getSteamIdentity() === 'standalone' ? STANDALONE_APP_ID : WE_APP_ID
  return send(proc, 'init', [appId]).then(
    () => {
      hasWarnedThisOutage = false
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
  if (!windowActive) throw new Error('Steam is only used while the window is open')
  if (!isSteamRunning()) throw new Error('Steam not running')
}

export async function whenHostReady(): Promise<void> {
  assertSteamUsable()
  if (!hostReady) hostReady = startHost()
  await hostReady
}

export async function steamCall<T>(method: string, ...args: unknown[]): Promise<T> {
  return steamRequest<T>(method, args)
}

async function steamRequest<T>(method: string, args: unknown[], onProgress?: (value: unknown) => void): Promise<T> {
  assertSteamUsable()
  inFlight++
  try {
    if (!hostReady) hostReady = startHost()
    await hostReady
    return (await send(host!, method, args, onProgress)) as T
  } finally {
    inFlight--
    if (inFlight === 0 && host && !windowActive) {
      console.log('[Steam] Window hidden, disconnecting')
      stopHost()
    }
  }
}

/** a call that runs long and reports its state on the way (an upload), see PROGRESS_IDLE_TIMEOUT_MS */
export function steamCallWithProgress<T>(method: string, args: unknown[], onProgress: (value: unknown) => void): Promise<T> {
  return steamRequest<T>(method, args, onProgress)
}

export function isSteamRunning(): boolean {
  if (!windowActive) return false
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

function getSubscribedIds(): Promise<bigint[]> {
  return steamCall<bigint[]>('workshop.getSubscribedItems')
}

// ISteamUGC::DeleteItem is not bound in steamworks.js, the Steam host calls it through the flat C API (like the votes)
export async function deleteWorkshopItemRaw(itemId: bigint): Promise<void> {
  await steamCall<bigint>('deleteItemRaw', itemId)
}

export function workshopCall<T>(method: string, ...args: unknown[]): Promise<T> {
  return steamCall<T>(`workshop.${method}`, ...args)
}

export async function subscribeToItem(itemId: bigint): Promise<void> {
  await steamCall('workshop.subscribe', itemId)
}

// subscribing doesn't reliably start a download, no-op when already there
export async function downloadItem(itemId: bigint, highPriority = true): Promise<boolean> {
  try {
    return await steamCall<boolean>('workshop.download', itemId, highPriority)
  } catch {
    return false
  }
}

// Steam drops overlapping workshop calls, so unsubscribes go one after another
const inUnsubscribeQueue = serialQueue()

export function unsubscribeFromItem(itemId: bigint): Promise<void> {
  return inUnsubscribeQueue(() => steamCall<void>('workshop.unsubscribe', itemId))
}

export function isSteamOnline(): Promise<boolean> {
  return steamCall<boolean>('isOnline')
}

export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { reject(new Error(`${label} timed out after ${ms}ms`)); }, ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err: unknown) => {
        clearTimeout(timer)
        reject(err instanceof Error ? err : new Error(String(err)))
      }
    )
  })
}

export async function openWorkshopItemOverlay(itemId: bigint): Promise<void> {
  await steamCall('overlay.activateToWebPage', `https://steamcommunity.com/sharedfiles/filedetails/?id=${itemId}`)
}

export async function getSubscribedItems(): Promise<string[]> {
  return (await getSubscribedIds()).map((id) => id.toString())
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

// subscribed but never fetched, not even flagged as needing an update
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
