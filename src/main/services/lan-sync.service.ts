import * as dgram from 'dgram'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { app } from 'electron'
import { IpcChannels } from '@shared/ipc-channels'
import {
  LAN_DEFAULT_PORT,
  LAN_SYNC_ROLES,
  cleanLanName,
  encodeBeacon,
  isPort,
  mirroredState,
  parseBeacon,
  readPlaylists,
  sameSnapshot,
  snapshotOf,
  type LanMessage,
  type LanPlaybackSnapshot,
  type LanServerInfo,
  type LanSyncSettings,
  type LanSyncStatus
} from '@shared/lanSync'
import { errorText } from '@shared/ipcError'
import type { Playlist } from '@shared/types'
import { openStore } from '../utils/safeStore'
import { writeJsonAtomic } from '../utils/fsync'
import { sendToRenderer } from '../utils/notifyWindow'
import { serialQueue } from '../utils/concurrency'
import { getWallpaper } from './library-store'
import { prepareFollowedItem } from './playlist-run'
import { getAllPlaylists, getPlaylist, onPlaylistsChanged, replaceAllPlaylists } from './playlist.service'
import {
  getPlaybackStates,
  onPlaybackStateChanged,
  onUpcomingItem,
  pausePlaylist,
  playItem,
  resumePlaylist,
  setServerFollowed,
  startPlaylist,
  stopPlaylist
} from './playlist-player.service'
import type { UpcomingItem } from './playlist-player-state'
import { startLanServer, connectLanClient, type LanClient, type LanServer } from './lan-sync-net'

const BEACON_MS = 1000
const DISCOVER_MS = 3000
const RECONNECT_MS = 3000
const NO_RETRY_REASONS = new Set(['secret', 'protocol'])

const store = openStore<LanSyncSettings>({
  name: 'lan-sync',
  defaults: {
    role: 'off',
    port: LAN_DEFAULT_PORT,
    name: cleanLanName(os.hostname(), 'WE Manager'),
    secret: '',
    serverAddress: '',
    serverPort: LAN_DEFAULT_PORT
  }
})

export function getSettings(): LanSyncSettings {
  return { ...store.store }
}

const IDLE_STATUS: LanSyncStatus = { state: 'off', clients: 0, server: null, error: null }

let status: LanSyncStatus = IDLE_STATUS

function setStatus(patch: Partial<LanSyncStatus>): void {
  status = { ...status, ...patch }
  sendToRenderer(IpcChannels.EVENT_LAN_SYNC_STATUS, status)
}

export function getLanSyncStatus(): LanSyncStatus {
  return status
}

let server: LanServer | null = null
let beacon: dgram.Socket | null = null
let beaconTimer: NodeJS.Timeout | null = null
let stopRelays: Array<() => void> = []
let lastPlaybackSent: LanPlaybackSnapshot | null = null

function currentSnapshot(): LanPlaybackSnapshot {
  return snapshotOf(getPlaybackStates())
}

function relayPlaylists(): void {
  server?.broadcast({ type: 'playlists', playlists: getAllPlaylists() })
}

function relayPlayback(): void {
  const snapshot = currentSnapshot()
  if (sameSnapshot(snapshot, lastPlaybackSent)) return
  lastPlaybackSent = snapshot
  server?.broadcast({ type: 'playback', playback: snapshot })
}

// clients follow the screen the snapshot mirrors, the next item of any other screen is none of theirs
function relayUpcoming(item: UpcomingItem): void {
  if (mirroredState(getPlaybackStates())?.screen !== item.screen) return
  server?.broadcast({ type: 'upcoming', itemId: item.itemId })
}

function ipv4ToInt(address: string): number {
  return address.split('.').reduce((acc, part) => ((acc << 8) | Number(part)) >>> 0, 0)
}

function intToIpv4(value: number): string {
  return [24, 16, 8, 0].map((shift) => (value >>> shift) & 0xff).join('.')
}

function broadcastTargets(): string[] {
  const targets = new Set(['255.255.255.255'])
  for (const infos of Object.values(os.networkInterfaces())) {
    for (const info of infos ?? []) {
      if (info.internal || info.family !== 'IPv4') continue
      const address = ipv4ToInt(info.address)
      const mask = ipv4ToInt(info.netmask)
      targets.add(intToIpv4((address | ~mask) >>> 0))
    }
  }
  return [...targets]
}

function startBeacon(port: number): void {
  const socket = dgram.createSocket('udp4')
  beacon = socket
  socket.on('error', () => {})
  socket.bind(() => {
    // stopped while binding: the timer would send on a closed socket
    if (beacon !== socket) return
    socket.setBroadcast(true)
    // every settings change restarts the beacon, so the name and the secret flag cannot go stale here
    const { name, secret } = getSettings()
    // the interfaces are looked at again every 30 beacons, a new network is picked up within that
    let targets: string[] = []
    let ticks = 0
    beaconTimer = setInterval(() => {
      if (ticks++ % 30 === 0) targets = broadcastTargets()
      const payload = encodeBeacon({ name, port, playlists: getAllPlaylists().length, needsSecret: secret !== '' })
      for (const target of targets) socket.send(payload, port, target)
    }, BEACON_MS)
  })
}

async function startServing(): Promise<void> {
  const settings = getSettings()
  lastPlaybackSent = null
  server = await startLanServer({
    port: settings.port,
    secret: settings.secret,
    playlists: getAllPlaylists,
    playback: currentSnapshot,
    onClientCount: (clients) => setStatus({ clients })
  })
  stopRelays = [onPlaylistsChanged(relayPlaylists), onPlaybackStateChanged(relayPlayback), onUpcomingItem(relayUpcoming)]
  startBeacon(server.port)
  setStatus({ ...IDLE_STATUS, state: 'serving' })
}

let client: LanClient | null = null
let reconnectTimer: NodeJS.Timeout | null = null
let lastApplied: LanPlaybackSnapshot | null = null
let waitingPlayback: LanPlaybackSnapshot | null = null

function applyPlaylists(playlists: Playlist[]): void {
  // only wallpapers this PC has are kept, the library scan would drop the others anyway
  const local = playlists.map((p) => ({ ...p, items: p.items.filter((item) => Boolean(getWallpaper(item.wallpaperId))) }))
  if (JSON.stringify(local) !== JSON.stringify(getAllPlaylists())) {
    replaceAllPlaylists(local)
    sendToRenderer(IpcChannels.EVENT_PLAYLISTS_SYNCED)
  }
  const ids = new Set(local.map((p) => p.id))
  for (const state of getPlaybackStates()) {
    if (state.playlistId && !ids.has(state.playlistId)) stopPlaylist(state.screen)
  }
  if (waitingPlayback) {
    const snapshot = waitingPlayback
    waitingPlayback = null
    applyPlayback(snapshot)
  }
}

function applyPlayback(snapshot: LanPlaybackSnapshot): void {
  if (snapshot.playlistId !== null) {
    const playlist = getPlaylist(snapshot.playlistId)
    if (!playlist || playlist.items.length === 0) {
      waitingPlayback = snapshot
      return
    }
  }
  waitingPlayback = null

  const previous = lastApplied
  if (snapshot.playlistId === null) {
    // also a playlist this PC resumed itself at start, its timers are off while it follows
    if (getPlaybackStates().some((state) => state.playlistId !== null)) stopPlaylist()
    lastApplied = snapshot
    return
  }
  const playlistId = snapshot.playlistId
  const playlistChanged = previous?.playlistId !== playlistId
  if (playlistChanged && !snapshot.currentItemId) {
    startPlaylist(playlistId)
    if (!snapshot.isPlaying) pausePlaylist()
  } else if (!playlistChanged && previous?.isPlaying !== snapshot.isPlaying) {
    if (snapshot.isPlaying) resumePlaylist()
    else pausePlaylist()
  }
  // set once the calls above went through, a snapshot that failed is tried again by the next one
  lastApplied = snapshot

  // a new playlist starts right on the server's item, without showing its own first
  if (snapshot.currentItemId && (playlistChanged || previous?.currentItemId !== snapshot.currentItemId)) {
    playItem(playlistId, snapshot.currentItemId)
      .then(() => {
        // the server may have paused while the item was still being shown
        if (lastApplied?.isPlaying === false) pausePlaylist()
      })
      .catch((error: unknown) => {
        if (lastApplied === snapshot) lastApplied = null
        console.warn("[LAN sync] could not show the server's item:", errorText(error))
      })
  }
}

function guarded(run: () => void): boolean {
  try {
    run()
    return true
  } catch (error) {
    setStatus({ state: 'error', error: errorText(error) })
    return false
  }
}

function onServerMessage(message: LanMessage): void {
  if (message.type === 'welcome') {
    const applied = guarded(() => {
      applyPlaylists(message.playlists)
      applyPlayback(message.playback)
    })
    if (applied) setStatus({ state: 'connected', server: serverLabel(), error: null })
  } else if (message.type === 'playlists') {
    guarded(() => applyPlaylists(message.playlists))
  } else if (message.type === 'playback') {
    guarded(() => applyPlayback(message.playback))
  } else if (message.type === 'upcoming') {
    const playlistId = lastApplied?.playlistId
    if (playlistId) guarded(() => prepareFollowedItem(playlistId, message.itemId))
  }
}

function serverLabel(): string {
  const settings = getSettings()
  return `${settings.serverAddress}:${settings.serverPort}`
}

function clearTimer(timer: NodeJS.Timeout | null): null {
  if (timer) clearTimeout(timer)
  return null
}

function clearClient(): void {
  reconnectTimer = clearTimer(reconnectTimer)
  client?.close()
  client = null
}

function connectClient(): void {
  const settings = getSettings()
  if (!settings.serverAddress || !isPort(settings.serverPort)) {
    setStatus({ state: 'error', server: null, error: 'noServer' })
    return
  }
  setStatus({ state: 'connecting', server: serverLabel(), error: null })
  const current: LanClient = connectLanClient({
    host: settings.serverAddress,
    port: settings.serverPort,
    secret: settings.secret,
    onMessage: onServerMessage,
    onClose: (reason) => {
      if (client !== current) return
      clearClient()
      setStatus({ state: 'error', error: reason })
      if (!NO_RETRY_REASONS.has(reason) && getSettings().role === 'client') {
        reconnectTimer = setTimeout(connectClient, RECONNECT_MS)
      }
    }
  })
  client = current
}

async function stopAll(): Promise<void> {
  beaconTimer = clearTimer(beaconTimer)
  for (const stop of stopRelays) stop()
  stopRelays = []
  beacon?.close()
  beacon = null
  const running = server
  server = null
  await running?.close()
  clearClient()
  lastApplied = null
  waitingPlayback = null
}

async function applyRole(): Promise<void> {
  await stopAll()
  noteLanRole()
  const { role } = getSettings()
  try {
    if (role === 'server') await startServing()
    else if (role === 'client') connectClient()
    else setStatus(IDLE_STATUS)
  } catch (error) {
    setStatus({ state: 'error', error: errorText(error) })
  }
}

function backupPlaylistsPath(): string {
  return path.join(app.getPath('userData'), 'playlists-before-lan-sync.json')
}

function restorePlaylistBackup(): void {
  const file = backupPlaylistsPath()
  if (!fs.existsSync(file)) return
  try {
    const saved = readPlaylists(JSON.parse(fs.readFileSync(file, 'utf8')))
    // the server's playback that waited for its playlist must not start on the restored ones
    waitingPlayback = null
    if (saved) applyPlaylists(saved)
    fs.rmSync(file, { force: true })
  } catch (error) {
    // the role is already saved, so a bad copy must not keep the restart from running; it is kept aside, not lost
    console.warn('[LAN sync] could not restore the playlists from before following a server:', errorText(error))
    try {
      fs.renameSync(file, `${file}.${Date.now()}.failed`)
    } catch {
      // left in place, the next restore tries it again
    }
  }
}

const updateQueue = serialQueue()

/** One change at a time: two quick role clicks would otherwise both look at the role from before either */
export function updateLanSync(patch: Partial<LanSyncSettings>): Promise<{ settings: LanSyncSettings; status: LanSyncStatus }> {
  return updateQueue(() => applyUpdate(patch))
}

async function applyUpdate(patch: Partial<LanSyncSettings>): Promise<{ settings: LanSyncSettings; status: LanSyncStatus }> {
  if (patch.role !== undefined && !LAN_SYNC_ROLES.includes(patch.role)) throw new Error('invalidRole')
  if (patch.port !== undefined && !isPort(patch.port)) throw new Error('invalidPort')
  if (patch.serverPort !== undefined && !isPort(patch.serverPort)) throw new Error('invalidPort')

  const before = getSettings()
  // written before the role is saved, a failed write must not leave the role changed without its backup
  if (patch.role === 'client' && before.role !== 'client' && !fs.existsSync(backupPlaylistsPath())) {
    await writeJsonAtomic(backupPlaylistsPath(), getAllPlaylists())
  }
  const changes: Partial<LanSyncSettings> = { ...patch }
  if (patch.name !== undefined) changes.name = cleanLanName(patch.name, before.name)
  if (patch.serverAddress !== undefined) changes.serverAddress = patch.serverAddress.trim()
  store.set(changes)

  const after = getSettings()
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    if (before.role === 'client' && after.role !== 'client') restorePlaylistBackup()
    await applyRole()
  }
  return { settings: after, status }
}

/** Run before the playlist player resumes, so a client's players never arm timers of their own */
export function noteLanRole(): void {
  setServerFollowed(getSettings().role === 'client')
}

export function initLanSync(): void {
  if (getSettings().role !== 'off') void updateQueue(applyRole)
}

export function discoverLanServers(port: number): Promise<LanServerInfo[]> {
  if (!isPort(port)) return Promise.reject(new Error('invalidPort'))
  return new Promise((resolve, reject) => {
    const found = new Map<string, LanServerInfo>()
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true })
    socket.on('message', (data, remote) => {
      const answer = parseBeacon(data)
      if (!answer) return
      found.set(`${remote.address}:${answer.port}`, { ...answer, address: remote.address })
    })
    let stopTimer: NodeJS.Timeout | undefined
    socket.on('error', (error) => {
      clearTimeout(stopTimer)
      socket.close()
      reject(error)
    })
    socket.bind(port, () => {
      stopTimer = setTimeout(() => {
        socket.close()
        resolve([...found.values()])
      }, DISCOVER_MS)
    })
  })
}
