import type { Playlist } from './types'
import { asNumber, asRecord, asRecords, asText } from './jsonValues'
import { ownItem, ownSettings } from './playlistFile'

export const LAN_SYNC_PROTOCOL = 1
export const LAN_BEACON_MAGIC = 'we-manager-sync'
export const LAN_DEFAULT_PORT = 47820
export const LAN_MIN_PORT = 1024
const LAN_MAX_LINE_CHARS = 64 * 1024 * 1024

export const LAN_SYNC_ROLES = ['off', 'server', 'client'] as const
export type LanSyncRole = (typeof LAN_SYNC_ROLES)[number]

export interface LanSyncSettings {
  role: LanSyncRole
  port: number
  name: string
  secret: string
  clientControl: boolean
  /** the server a client connects to; several servers can share a network, so the pair is chosen, not found */
  serverAddress: string
  serverPort: number
}

const LAN_COMMANDS = ['next', 'previous', 'pause', 'resume', 'pauseWallpapers', 'resumeWallpapers'] as const
export type LanCommand = (typeof LAN_COMMANDS)[number]

export interface LanSyncStatus {
  state: 'off' | 'serving' | 'connecting' | 'connected' | 'error'
  clients: number
  wallpapersPaused: boolean
  controlsServer: boolean
  /** what the server does, while it takes this PC's commands */
  serverPlayback: LanPlaybackSnapshot | null
  server: string | null
  error: string | null
}

export interface LanServerInfo {
  address: string
  port: number
  name: string
  playlists: number
  needsSecret: boolean
}

export interface LanPlaybackSnapshot {
  playlistId: string | null
  isPlaying: boolean
  currentItemId: string | null
  wallpapersPaused?: boolean
}

/** How long the server's video has been running, an age needs no clocks that agree */
export interface LanVideoPosition {
  itemId: string
  elapsedMs: number
}

export type LanMessage =
  | { type: 'hello'; protocol: number; secret: string }
  | { type: 'welcome'; playlists: Playlist[]; playback: LanPlaybackSnapshot; position?: LanVideoPosition; commands?: boolean }
  | { type: 'denied'; reason: 'protocol' | 'secret' }
  | { type: 'playlists'; playlists: Playlist[] }
  | { type: 'playback'; playback: LanPlaybackSnapshot }
  | { type: 'upcoming'; itemId: string }
  | { type: 'position'; position: LanVideoPosition }
  | { type: 'command'; command: LanCommand }

export function encodeLine(message: LanMessage): string {
  return JSON.stringify(message) + '\n'
}

export class LineReader {
  constructor(private readonly maxChars = LAN_MAX_LINE_CHARS) {}

  private pending = ''
  private scanned = 0
  private decoder = new TextDecoder('utf-8')

  push(chunk: Uint8Array | string): LanMessage[] {
    this.pending += typeof chunk === 'string' ? chunk : this.decoder.decode(chunk, { stream: true })
    if (this.pending.length > this.maxChars) {
      this.pending = ''
      this.scanned = 0
      throw new Error('line too long')
    }
    const messages: LanMessage[] = []
    let start = 0
    for (let end = this.pending.indexOf('\n', this.scanned); end !== -1; end = this.pending.indexOf('\n', start)) {
      const message = parseMessage(this.pending.slice(start, end))
      if (message) messages.push(message)
      start = end + 1
    }
    this.pending = this.pending.slice(start)
    this.scanned = this.pending.length
    return messages
  }
}

function parseMessage(line: string): LanMessage | null {
  if (!line.trim()) return null
  try {
    return readMessage(JSON.parse(line))
  } catch {
    return null
  }
}

/** Playlists from a peer or a saved copy, cleaned the way an imported playlist file is; null when it is no list of playlists */
export function readPlaylists(value: unknown): Playlist[] | null {
  if (!Array.isArray(value)) return null
  const playlists: Playlist[] = []
  for (const entry of value) {
    const p = asRecord(entry)
    const id = asText(p?.id)
    if (!p || !id || typeof p.title !== 'string' || !Array.isArray(p.items)) return null
    playlists.push({
      id,
      title: p.title,
      settings: ownSettings(p.settings),
      items: asRecords(p.items).map(ownItem).filter((item) => item !== null),
      createdAt: asNumber(p.createdAt) ?? 0,
      updatedAt: asNumber(p.updatedAt) ?? 0
    })
  }
  return playlists
}

function readPlayback(value: unknown): LanPlaybackSnapshot | null {
  const r = asRecord(value)
  if (!r || typeof r.isPlaying !== 'boolean') return null
  const playlistId = r.playlistId === null ? null : asText(r.playlistId)
  const currentItemId = r.currentItemId === null ? null : asText(r.currentItemId)
  if (playlistId === undefined || currentItemId === undefined) return null
  const wallpapersPaused = typeof r.wallpapersPaused === 'boolean' ? { wallpapersPaused: r.wallpapersPaused } : {}
  return { playlistId, isPlaying: r.isPlaying, currentItemId, ...wallpapersPaused }
}

function readPosition(value: unknown): LanVideoPosition | null {
  const r = asRecord(value)
  const itemId = asText(r?.itemId)
  const elapsedMs = asNumber(r?.elapsedMs)
  return itemId && elapsedMs !== undefined && elapsedMs >= 0 ? { itemId, elapsedMs } : null
}

function readMessage(value: unknown): LanMessage | null {
  const r = asRecord(value)
  switch (r?.type) {
    case 'hello':
      return typeof r.protocol === 'number' && typeof r.secret === 'string' ? { type: 'hello', protocol: r.protocol, secret: r.secret } : null
    case 'welcome': {
      const playlists = readPlaylists(r.playlists)
      const playback = readPlayback(r.playback)
      if (!playlists || !playback) return null
      const position = readPosition(r.position)
      return { type: 'welcome', playlists, playback, ...(position ? { position } : {}), ...(r.commands === true ? { commands: true } : {}) }
    }
    case 'denied':
      return r.reason === 'protocol' || r.reason === 'secret' ? { type: 'denied', reason: r.reason } : null
    case 'playlists': {
      const playlists = readPlaylists(r.playlists)
      return playlists && { type: 'playlists', playlists }
    }
    case 'playback': {
      const playback = readPlayback(r.playback)
      return playback && { type: 'playback', playback }
    }
    case 'upcoming': {
      const itemId = asText(r.itemId)
      return itemId ? { type: 'upcoming', itemId } : null
    }
    case 'position': {
      const position = readPosition(r.position)
      return position && { type: 'position', position }
    }
    case 'command': {
      const command = LAN_COMMANDS.find((c) => c === r.command)
      return command ? { type: 'command', command } : null
    }
    default:
      return null
  }
}

type LanBeacon = Omit<LanServerInfo, 'address'>

export function encodeBeacon(beacon: LanBeacon): Buffer {
  return Buffer.from(JSON.stringify({ magic: LAN_BEACON_MAGIC, protocol: LAN_SYNC_PROTOCOL, ...beacon }))
}

export function parseBeacon(data: Buffer | string): LanBeacon | null {
  try {
    const value = asRecord(JSON.parse(data.toString()))
    if (!value || value.magic !== LAN_BEACON_MAGIC || value.protocol !== LAN_SYNC_PROTOCOL) return null
    if (typeof value.name !== 'string' || !isPort(value.port)) return null
    if (typeof value.playlists !== 'number' || typeof value.needsSecret !== 'boolean') return null
    return { name: value.name, port: value.port, playlists: value.playlists, needsSecret: value.needsSecret }
  } catch {
    return null
  }
}

export function isPort(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= LAN_MIN_PORT && value <= 65535
}

export function sameSnapshot(a: LanPlaybackSnapshot | null, b: LanPlaybackSnapshot | null): boolean {
  if (!a || !b) return a === b
  return a.playlistId === b.playlistId && a.isPlaying === b.isPlaying && a.currentItemId === b.currentItemId && !!a.wallpapersPaused === !!b.wallpapersPaused
}

export function mirroredState<T extends LanPlaybackSnapshot>(states: T[]): T | undefined {
  return states.find((s) => s.playlistId !== null)
}

export function snapshotOf(states: LanPlaybackSnapshot[]): LanPlaybackSnapshot {
  const active = mirroredState(states)
  if (!active) return { playlistId: null, isPlaying: false, currentItemId: null }
  return { playlistId: active.playlistId, isPlaying: active.isPlaying, currentItemId: active.currentItemId }
}

export const LAN_NAME_MAX = 64

export function cleanLanName(raw: string, fallback: string): string {
  return raw.trim().slice(0, LAN_NAME_MAX) || fallback
}
