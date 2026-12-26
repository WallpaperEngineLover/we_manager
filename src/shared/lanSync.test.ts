import { describe, expect, it } from 'vitest'
import {
  LAN_BEACON_MAGIC,
  LAN_SYNC_PROTOCOL,
  LineReader,
  encodeBeacon,
  encodeLine,
  parseBeacon,
  readPlaylists,
  sameSnapshot,
  snapshotOf
} from './lanSync'

describe('line framing', () => {
  it('joins messages split across chunks and skips broken lines', () => {
    const reader = new LineReader()
    const line = encodeLine({ type: 'upcoming', itemId: '5' })
    expect(reader.push(line.slice(0, 7))).toEqual([])
    expect(reader.push(line.slice(7) + 'not json\n' + encodeLine({ type: 'denied', reason: 'secret' }))).toEqual([
      { type: 'upcoming', itemId: '5' },
      { type: 'denied', reason: 'secret' }
    ])
  })
})

describe('line framing of non-ASCII text', () => {
  it('keeps a multi-byte character that a read boundary splits', () => {
    const reader = new LineReader()
    const bytes = Buffer.from(encodeLine({ type: 'playlists', playlists: [{ id: 'a', title: 'Ґдє', items: [], settings: {} }] } as never))
    const cut = bytes.indexOf(Buffer.from('Ґ')) + 1
    expect(reader.push(bytes.subarray(0, cut))).toEqual([])
    const [message] = reader.push(bytes.subarray(cut))
    expect(message).toMatchObject({ type: 'playlists', playlists: [{ title: 'Ґдє' }] })
  })
})

describe('message shapes', () => {
  it('drops messages whose payload has the wrong shape', () => {
    const reader = new LineReader()
    const messages = reader.push(
      [
        { type: 'playlists', playlists: 'nope' },
        { type: 'welcome', playlists: [], playback: { playlistId: 1 } },
        { type: 'playback', playback: { playlistId: null, isPlaying: false, currentItemId: null } },
        { type: 'unknown' }
      ]
        .map((m) => JSON.stringify(m) + '\n')
        .join('')
    )
    expect(messages).toEqual([{ type: 'playback', playback: { playlistId: null, isPlaying: false, currentItemId: null } }])
  })
})

describe('commands and video positions', () => {
  const read = (message: unknown) => new LineReader().push(JSON.stringify(message) + '\n')

  it('takes known commands only', () => {
    expect(read({ type: 'command', command: 'pauseWallpapers' })).toEqual([{ type: 'command', command: 'pauseWallpapers' }])
    expect(read({ type: 'command', command: 'format' })).toEqual([])
    expect(read({ type: 'command', command: 'toString' })).toEqual([])
  })

  it('drops a position that is not one', () => {
    expect(read({ type: 'position', position: { itemId: '5', elapsedMs: 1200 } })).toHaveLength(1)
    expect(read({ type: 'position', position: { itemId: '5', elapsedMs: -1 } })).toEqual([])
    expect(read({ type: 'position', position: null })).toEqual([])
  })

  it('reads a welcome with and without the newer fields', () => {
    const playback = { playlistId: null, isPlaying: false, currentItemId: null }
    expect(read({ type: 'welcome', playlists: [], playback })).toEqual([{ type: 'welcome', playlists: [], playback }])
    const full = { type: 'welcome', playlists: [], playback: { ...playback, wallpapersPaused: true }, position: { itemId: '5', elapsedMs: 3 }, commands: true }
    expect(read(full)).toEqual([full])
  })
})

describe('discovery beacon', () => {
  it('round trips and rejects other traffic', () => {
    const data = encodeBeacon({ name: 'Living room', port: 47820, playlists: 3, needsSecret: true })
    expect(parseBeacon(data)).toEqual({ name: 'Living room', port: 47820, playlists: 3, needsSecret: true })
    expect(parseBeacon(Buffer.from('{"magic":"other"}'))).toBeNull()
    expect(parseBeacon(Buffer.from(JSON.stringify({ magic: LAN_BEACON_MAGIC, protocol: LAN_SYNC_PROTOCOL + 1, name: 'x', port: 2000, playlists: 0, needsSecret: false })))).toBeNull()
    expect(parseBeacon(Buffer.from('garbage'))).toBeNull()
  })
})

describe('received playlists', () => {
  it('cleans settings and items like an imported playlist file', () => {
    const [playlist] = readPlaylists([
      { id: 'a', title: 'A', settings: { mode: 'bogus', defaultVolume: 300 }, items: [{ wallpaperId: '1', volume: -5 }, { nope: true }] }
    ])!
    expect(playlist.settings.mode).toBeUndefined()
    expect(playlist.settings.defaultVolume).toBe(100)
    expect(playlist.items).toEqual([{ wallpaperId: '1', volume: 0 }])
  })

  it('refuses anything that is not a list of playlists', () => {
    expect(readPlaylists({})).toBeNull()
    expect(readPlaylists([{ id: 'a', items: [] }])).toBeNull()
  })
})

describe('playback snapshots', () => {
  it('takes the first screen that plays a playlist', () => {
    expect(snapshotOf([])).toEqual({ playlistId: null, isPlaying: false, currentItemId: null })
    expect(
      snapshotOf([
        { playlistId: null, isPlaying: false, currentItemId: null },
        { playlistId: 'a', isPlaying: true, currentItemId: '42' }
      ])
    ).toEqual({ playlistId: 'a', isPlaying: true, currentItemId: '42' })
  })

  it('compares snapshots field by field', () => {
    const a = { playlistId: 'a', isPlaying: true, currentItemId: '1' }
    expect(sameSnapshot(a, { ...a })).toBe(true)
    expect(sameSnapshot(a, { ...a, isPlaying: false })).toBe(false)
    expect(sameSnapshot(a, { ...a, wallpapersPaused: false })).toBe(true)
    expect(sameSnapshot(a, { ...a, wallpapersPaused: true })).toBe(false)
    expect(sameSnapshot(a, null)).toBe(false)
    expect(sameSnapshot(null, null)).toBe(true)
  })
})
