import * as dgram from 'dgram'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { setTimeout as sleep } from 'timers/promises'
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
  type LanCommand,
  type LanMessage,
  type LanPlaybackSnapshot,
  type LanServerInfo,
  type LanSyncSettings,
  type LanSyncStatus,
  type LanVideoPosition
} from '@shared/lanSync'
import { errorText } from '@shared/ipcError'
import type { Playlist } from '@shared/types'
import { openStore } from '../utils/safeStore'
import { writeJsonAtomic } from '../utils/fsync'
import { sendToRenderer } from '../utils/notifyWindow'
import { serialQueue } from '../utils/concurrency'
import { getWallpaper } from './library-store'
import { alignVideo, videoPosition } from './lan-video'
import { onLweShown } from './lwe-instances'
import { onUserPausedWallpapers, runCommand, setCommandForwarder } from './playback-control'
import { areWallpapersPaused, setWallpapersPaused } from './playlist-pause.service'
import { prepareFollowedItem } from './playlist-run'
import { getAllPlaylists, getPlaylist, onPlaylistsChanged, replaceAllPlaylists } from './playlist.service'
import {
  getPlaybackStates,
  onPlaybackStateChanged,
  onUpcomingItem,
  pausePlaylist,
  playItem,
  playlistVolumeEdited,
  resumePlaylist,
  setServerFollowed,
  startPlaylist,
  stopPlaylist
} from './playlist-player.service'
import { getShowingStates, onItemShowing, type UpcomingItem } from './playlist-player-state'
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
    clientControl: true,
    serverAddress: '',
    serverPort: LAN_DEFAULT_PORT
  }
})

export function getSettings(): LanSyncSettings {
  return { ...store.store }
}

const IDLE_STATUS: LanSyncStatus = { state: 'off', clients: 0, wallpapersPaused: false, controlsServer: false, serverPlayback: null, server: null, error: null }

let status: LanSyncStatus = IDLE_STATUS

function setStatus(patch: Partial<LanSyncStatus>): void {
  status = { ...status, ...patch, wallpapersPaused: areWallpapersPaused() }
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
  return { ...snapshotOf(getShowingStates()), wallpapersPaused: areWallpapersPaused() }
}

function currentPosition(): LanVideoPosition | null {
  const state = mirroredState(getShowingStates())
  return state?.currentItemId ? videoPosition(state.currentItemId, state.screen) : null
}

function relayPlaylists(): void {
  server?.broadcast({ type: 'playlists', playlists: getAllPlaylists() })
}

const mayStandStill = ({ isPlaying, wallpapersPaused }: LanPlaybackSnapshot): boolean => !isPlaying || wallpapersPaused === true

function relayPlayback(): void {
  const snapshot = currentSnapshot()
  if (sameSnapshot(snapshot, lastPlaybackSent)) return
  const goesOn = !mayStandStill(snapshot) && (!lastPlaybackSent || mayStandStill(lastPlaybackSent))
  lastPlaybackSent = snapshot
  server?.broadcast({ type: 'playback', playback: snapshot })
  // clients forgot the position with the pause
  if (goesOn) relayPosition()
}

function relayPosition(): void {
  const position = currentPosition()
  if (position) server?.broadcast({ type: 'position', position })
}

onUserPausedWallpapers(() => {
  setStatus({})
  relayPlayback()
})

function runForClient(command: LanCommand): void {
  runCommand(command).catch((error: unknown) => { console.warn(`[LAN sync] ${command} failed:`, errorText(error)) })
}

// clients follow the screen the snapshot mirrors, the next item of any other screen is none of theirs
function relayUpcoming(item: UpcomingItem): void {
  if (mirroredState(getShowingStates())?.screen !== item.screen) return
  // a resumed player names the next item before its own state goes out, clients prepare nothing until they have that
  setImmediate(() => { server?.broadcast({ type: 'upcoming', itemId: item.itemId }) })
}

function broadcastTargets(): string[] {
  const targets = new Set(['255.255.255.255'])
  for (const infos of Object.values(os.networkInterfaces())) {
    for (const info of infos ?? []) {
      if (info.internal || info.family !== 'IPv4') continue
      const mask = info.netmask.split('.').map(Number)
      targets.add(info.address.split('.').map((part, i) => Number(part) | (~mask[i] & 0xff)).join('.'))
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
      // also on the default port: a client that does not know this server's port finds it there
      for (const target of targets) {
        for (const to of new Set([LAN_DEFAULT_PORT, port])) socket.send(payload, to, target)
      }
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
    position: currentPosition,
    onCommand: settings.clientControl ? runForClient : undefined,
    onClientCount: (clients) => setStatus({ clients })
  })
  stopRelays = [onPlaylistsChanged(relayPlaylists), onPlaybackStateChanged(relayPlayback), onItemShowing(relayPlayback), onUpcomingItem(relayUpcoming), onLweShown(relayPosition)]
  startBeacon(server.port)
  setStatus({ ...IDLE_STATUS, state: 'serving' })
}

let client: LanClient | null = null
let reconnectTimer: NodeJS.Timeout | null = null
let lastApplied: LanPlaybackSnapshot | null = null
let waitingPlayback: LanPlaybackSnapshot | null = null
let serverVideo: { itemId: string; startedAt: number } | null = null
let serverPaused: boolean | null = null
// the server's item being put on screen: a build prepared before that switch would be thrown away by it
let showing: Promise<unknown> = Promise.resolve()

function followVolumes(before: Playlist[], after: Playlist[]): void {
  for (const { id, settings, items } of after) {
    const old = before.find((playlist) => playlist.id === id)
    if (!old) continue
    if (old.settings.defaultVolume !== settings.defaultVolume) playlistVolumeEdited(id)
    const volumes = new Map(old.items.map((item) => [item.wallpaperId, item.volume]))
    for (const { wallpaperId, volume } of items) {
      if (volumes.has(wallpaperId) && volumes.get(wallpaperId) !== volume) playlistVolumeEdited(id, wallpaperId)
    }
  }
}

function applyPlaylists(playlists: Playlist[]): void {
  // only wallpapers this PC has are kept, the library scan would drop the others anyway
  const local = playlists.map((p) => ({ ...p, items: p.items.filter((item) => Boolean(getWallpaper(item.wallpaperId))) }))
  const before = getAllPlaylists()
  if (JSON.stringify(local) !== JSON.stringify(before)) {
    replaceAllPlaylists(local)
    followVolumes(before, local)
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
    showing = playItem(playlistId, snapshot.currentItemId)
      .then(() => {
        // the server may have paused while the item was still being shown
        if (lastApplied?.isPlaying === false) pausePlaylist()
      })
      .catch((error: unknown) => {
        // the next snapshot tries it again, a pause is followed on the wallpaper that stayed
        if (lastApplied === snapshot) lastApplied = { ...snapshot, currentItemId: null }
        console.warn("[LAN sync] could not show the server's item:", errorText(error))
      })
  }
}

function notePosition({ itemId, elapsedMs }: LanVideoPosition): void {
  serverVideo = { itemId, startedAt: Date.now() - elapsedMs }
  followVideo()
}

// whichever comes last starts it: the server's position, or this PC's engine showing the video
function followVideo(): void {
  if (!serverVideo || lastApplied?.currentItemId !== serverVideo.itemId) return
  alignVideo(serverVideo.itemId, serverVideo.startedAt).catch((error: unknown) => {
    console.warn("[LAN sync] could not move the video to the server's position:", errorText(error))
  })
}

// only a change on the server counts, a client it takes no commands from may have paused its own wallpapers
function followPause({ wallpapersPaused }: LanPlaybackSnapshot): void {
  if (wallpapersPaused === undefined || wallpapersPaused === serverPaused) return
  serverPaused = wallpapersPaused
  setWallpapersPaused(wallpapersPaused)
  setStatus({})
}

function guarded(run: () => void): boolean {
  try {
    run()
    // only a message before this one had failed, the connection was there all the time
    if (client && status.state === 'error') setStatus({ state: 'connected', error: null })
    return true
  } catch (error) {
    setStatus({ state: 'error', error: errorText(error) })
    return false
  }
}

function onServerMessage(message: LanMessage): void {
  if (message.type === 'welcome') {
    if (message.commands) {
      serverPaused = null
      // the buttons acted on this PC while the connection was gone
      if (lastApplied) lastApplied = snapshotOf(getShowingStates())
    }
    followPause(message.playback)
    setCommandForwarder(message.commands ? (command) => client?.send({ type: 'command', command }) : null, () => status.serverPlayback)
    const applied = guarded(() => {
      applyPlaylists(message.playlists)
      applyPlayback(message.playback)
    })
    setStatus({
      ...(applied ? { state: 'connected', error: null } : {}),
      controlsServer: message.commands === true,
      serverPlayback: message.commands ? message.playback : null,
      server: serverLabel()
    })
    if (message.position) notePosition(message.position)
  } else if (message.type === 'playlists') {
    guarded(() => applyPlaylists(message.playlists))
  } else if (message.type === 'playback') {
    if (mayStandStill(message.playback)) serverVideo = null
    if (status.serverPlayback) setStatus({ serverPlayback: message.playback })
    followPause(message.playback)
    guarded(() => applyPlayback(message.playback))
  } else if (message.type === 'position') {
    notePosition(message.position)
  } else if (message.type === 'upcoming') {
    const playlistId = lastApplied?.playlistId
    if (!playlistId) return
    void showing.then(() => {
      // the server may have gone on to that item while the one before was still being shown
      if (lastApplied?.currentItemId !== message.itemId) guarded(() => prepareFollowedItem(playlistId, message.itemId))
    })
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
  setCommandForwarder(null)
}

function connectClient(): void {
  const settings = getSettings()
  if (!settings.serverAddress || !isPort(settings.serverPort)) {
    setStatus({ state: 'error', serverPlayback: null, server: null, error: 'noServer' })
    return
  }
  setStatus({ state: 'connecting', serverPlayback: null, server: serverLabel(), error: null })
  const current: LanClient = connectLanClient({
    host: settings.serverAddress,
    port: settings.serverPort,
    secret: settings.secret,
    onMessage: onServerMessage,
    onClose: (reason) => {
      if (client !== current) return
      clearClient()
      setStatus({ state: 'error', serverPlayback: null, error: reason })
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
  serverVideo = null
  serverPaused = null
}

async function applyRole(): Promise<void> {
  await stopAll()
  noteLanRole()
  const { role } = getSettings()
  try {
    if (role === 'server') await startServing()
    else if (role === 'client') {
      stopRelays = [onLweShown(followVideo)]
      connectClient()
    }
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
    if (!saved) throw new Error(`${file} holds no list of playlists`)
    // the server's playback that waited for its playlist must not start on the restored ones
    waitingPlayback = null
    applyPlaylists(saved)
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
  // Connect with the same server again: a refusal (password, protocol) is not retried on its own
  const reconnect = patch.role === 'client' && after.role === 'client' && status.state === 'error'
  if (reconnect || JSON.stringify(before) !== JSON.stringify(after)) {
    if (before.role === 'client' && after.role !== 'client') restorePlaylistBackup()
    // the button that would wake them goes away with the role
    if (before.role !== after.role) setWallpapersPaused(false)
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

function listenForBeacons(port: number, onServer: (server: LanServerInfo) => void): Promise<() => void> {
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true })
    socket.on('message', (data, remote) => {
      const answer = parseBeacon(data)
      if (answer) onServer({ ...answer, address: remote.address })
    })
    socket.once('error', (error) => {
      socket.close()
      reject(error)
    })
    socket.bind(port, () => {
      socket.removeAllListeners('error')
      socket.on('error', (error) => { console.warn('[LAN sync] search error:', error.message) })
      resolve(() => { socket.close() })
    })
  })
}

/** Servers announce themselves on the default port and on their own, older ones only on their own */
export async function discoverLanServers(port: number): Promise<LanServerInfo[]> {
  if (!isPort(port)) throw new Error('invalidPort')
  const found = new Map<string, LanServerInfo>()
  const listens = await Promise.allSettled(
    [...new Set([LAN_DEFAULT_PORT, port])].map((p) => listenForBeacons(p, (s) => found.set(`${s.address}:${s.port}`, s)))
  )
  const stops = listens.flatMap((l) => (l.status === 'fulfilled' ? [l.value] : []))
  if (stops.length === 0) throw (listens[0] as PromiseRejectedResult).reason
  await sleep(DISCOVER_MS)
  for (const stop of stops) stop()
  return [...found.values()]
}
