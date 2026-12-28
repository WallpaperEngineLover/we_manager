import * as realDgram from 'dgram'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LAN_DEFAULT_PORT, encodeBeacon, type LanSyncSettings } from '@shared/lanSync'
import type { Playlist, PlaylistPlaybackState } from '@shared/types'

const PLAYLIST = { id: 'p', title: 'P', settings: {}, items: [{ wallpaperId: '1' }, { wallpaperId: '2' }], createdAt: 0, updatedAt: 0 } as unknown as Playlist

let dir = ''
const loaded: { stop: () => Promise<unknown> }[] = []

async function pc(name: string) {
  vi.resetModules()
  const store = { role: 'off', port: 0, name, secret: '', clientControl: true, serverAddress: '', serverPort: 0 } as LanSyncSettings
  const own = {
    states: [] as PlaylistPlaybackState[],
    playlists: [PLAYLIST],
    calls: [] as string[],
    beacons: [] as number[],
    aligned: [] as [string, number][],
    video: null as { itemId: string; elapsedMs: number } | null,
    paused: false,
    canPause: true,
    lacks: '',
    diskFull: false,
    showing: () => {},
    shown: () => {},
    edited: () => {}
  }
  const call = (text: string) => { own.calls.push(text) }
  vi.doMock('electron', () => ({ app: { getPath: () => path.join(dir, name) } }))
  fs.mkdirSync(path.join(dir, name))
  vi.doMock('dgram', () => ({
    createSocket: () => ({
      on: () => {},
      bind: (cb: () => void) => { cb() },
      setBroadcast: () => {},
      send: (_data: Buffer, port: number) => { own.beacons.push(port) },
      close: () => {}
    })
  }))
  vi.doMock('../utils/safeStore', () => ({ openStore: () => ({ get store() { return store }, set: (patch: object) => Object.assign(store, patch) }) }))
  vi.doMock('../utils/notifyWindow', () => ({ sendToRenderer: () => {} }))
  vi.doMock('./library-store', () => ({ getWallpaper: (id: string) => ({ id }) }))
  vi.doMock('./lan-video', () => ({
    videoPosition: () => own.video,
    alignVideo: async (id: string, startedAt: number) => { own.aligned.push([id, startedAt]) }
  }))
  vi.doMock('./lwe-instances', () => ({ onLweShown: (cb: () => void) => { own.shown = cb; return () => {} } }))
  vi.doMock('./playlist-pause.service', () => ({
    areWallpapersPaused: () => own.paused,
    setWallpapersPaused: (paused: boolean) => { own.paused = paused && own.canPause }
  }))
  vi.doMock('./playlist-run', () => ({ prepareFollowedItem: () => {} }))
  vi.doMock('./playlist.service', () => ({
    getAllPlaylists: () => own.playlists,
    getPlaylist: () => PLAYLIST,
    onPlaylistsChanged: (cb: () => void) => { own.edited = cb; return () => {} },
    replaceAllPlaylists: (next: Playlist[]) => { own.playlists = next }
  }))
  vi.doMock('./playlist-player-state', () => ({
    getShowingStates: () => own.states,
    onItemShowing: (cb: () => void) => { own.showing = cb; return () => {} }
  }))
  vi.doMock('./playlist-player.service', () => ({
    getPlaybackState: () => own.states[0] ?? { isPlaying: false },
    getPlaybackStates: () => own.states,
    onPlaybackStateChanged: () => () => {},
    onUpcomingItem: () => () => {},
    nextItem: async () => { call('next') },
    previousItem: async () => { call('previous') },
    pausePlaylist: () => {
      if (own.diskFull) throw new Error('ENOSPC')
      call('pause')
    },
    resumePlaylist: () => { call('resume') },
    togglePlayback: () => { call('toggle') },
    startPlaylist: (id: string) => { call(`start ${id}`) },
    stopPlaylist: () => { call('stop') },
    playItem: async (_playlist: string, item: string) => {
      if (item === own.lacks) throw new Error(`Wallpaper ${item} is not in this playlist`)
      call(`play ${item}`)
    },
    playlistVolumeEdited: (...edited: string[]) => { call(`volume ${edited.join(' ')}`) },
    setServerFollowed: () => {}
  }))
  const lan = await import('./lan-sync.service')
  const control = await import('./playback-control')
  loaded.push({ stop: () => lan.updateLanSync({ role: 'off' }) })
  return { ...lan, control, own }
}

const playing = (item: string): PlaylistPlaybackState[] => [
  { screen: '*', playlistId: 'p', currentItemId: item, currentIndex: 0, isPlaying: true, order: ['1', '2'] }
]

async function freePort(): Promise<number> {
  const net = await import('net')
  const probe = net.createServer()
  await new Promise<void>((done) => probe.listen(0, () => done()))
  const { port } = probe.address() as import('net').AddressInfo
  await new Promise((done) => probe.close(done))
  return port
}

async function pair(clientPc: { lacks?: string; canPause?: boolean } = {}) {
  const port = await freePort()
  const server = await pc('server')
  server.own.states = playing('1')
  await server.updateLanSync({ role: 'server', port })
  const client = await pc('client')
  Object.assign(client.own, clientPc)
  await client.updateLanSync({ role: 'client', port: LAN_DEFAULT_PORT, serverAddress: '127.0.0.1', serverPort: port })
  return { server, client, port }
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wem-lan-'))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(async () => {
  for (const { stop } of loaded.splice(0)) await stop()
  vi.doUnmock('dgram')
  vi.restoreAllMocks()
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('a client and a server', () => {
  it('switches when the server starts to switch, and aligns with its video', async () => {
    const { server, client } = await pair()
    await vi.waitFor(() => { expect(client.own.calls).toContain('play 1') })

    server.own.states = playing('2')
    server.own.showing()
    await vi.waitFor(() => { expect(client.own.calls).toContain('play 2') })

    server.own.video = { itemId: '2', elapsedMs: 5000 }
    server.own.shown()
    await vi.waitFor(() => { expect(client.own.aligned).toHaveLength(1) })
    const [id, startedAt] = client.own.aligned[0]
    expect(id).toBe('2')
    expect(Math.abs(Date.now() - 5000 - startedAt)).toBeLessThan(1000)
  })

  it('forgets where the video of the server was once that stood still', async () => {
    const { server, client } = await pair()
    await vi.waitFor(() => { expect(client.own.calls).toContain('play 1') })
    server.own.video = { itemId: '1', elapsedMs: 5000 }
    server.own.shown()
    await vi.waitFor(() => { expect(client.own.aligned).toHaveLength(1) })

    server.own.video = null
    await server.control.userCommand('pauseWallpapers')
    await vi.waitFor(() => { expect(client.own.paused).toBe(true) })
    client.own.shown()
    expect(client.own.aligned).toHaveLength(1)

    server.own.video = { itemId: '1', elapsedMs: 6000 }
    await server.control.userCommand('resumeWallpapers')
    await vi.waitFor(() => { expect(client.own.aligned).toHaveLength(2) })
    expect(Math.abs(Date.now() - 6000 - client.own.aligned[1][1])).toBeLessThan(1000)
  })

  it('pauses with the server also on an item this PC lacks, and tries that one again', async () => {
    const { server, client } = await pair({ lacks: '2' })
    await vi.waitFor(() => { expect(client.own.calls).toContain('play 1') })
    server.own.states = playing('2')
    server.own.showing()
    await vi.waitFor(() => { expect(console.warn).toHaveBeenCalled() })

    client.own.lacks = ''
    server.own.states = [{ ...playing('2')[0], isPlaying: false }]
    server.own.showing()
    await vi.waitFor(() => { expect(client.own.calls).toContain('play 2') })
    expect(client.own.calls.indexOf('pause')).toBeGreaterThan(-1)
    expect(client.own.calls.indexOf('pause')).toBeLessThan(client.own.calls.indexOf('play 2'))
  })

  it('is connected again in the settings once a message goes through after one that failed', async () => {
    const { server, client } = await pair()
    await vi.waitFor(() => { expect(client.getLanSyncStatus().state).toBe('connected') })
    client.own.diskFull = true
    server.own.states = [{ ...playing('1')[0], isPlaying: false }]
    server.own.showing()
    await vi.waitFor(() => { expect(client.getLanSyncStatus()).toMatchObject({ state: 'error', error: 'ENOSPC' }) })

    client.own.diskFull = false
    server.own.states = playing('2')
    server.own.showing()
    await vi.waitFor(() => { expect(client.getLanSyncStatus()).toMatchObject({ state: 'connected', error: null, controlsServer: true }) })
  })

  it('is in line with the server again after a reconnect', async () => {
    const { server, client } = await pair()
    await vi.waitFor(() => { expect(client.own.calls).toContain('play 1') })
    const reconnect = async (name: string, meanwhile: PlaylistPlaybackState[]) => {
      await server.updateLanSync({ name })
      await vi.waitFor(() => { expect(client.getLanSyncStatus().state).toBe('error') })
      client.own.states = meanwhile
      client.own.calls = []
      await vi.waitFor(() => { expect(client.getLanSyncStatus().state).toBe('connected') }, 5000)
    }
    await reconnect('nothing pressed', playing('1'))
    expect(client.own.calls).toEqual([])
    await reconnect('paused', [{ ...playing('1')[0], isPlaying: false }])
    expect(client.own.calls).toEqual(['resume'])
    await reconnect('next', playing('2'))
    await vi.waitFor(() => { expect(client.own.calls).toEqual(['play 1']) })
  }, 20_000)

  it('passes changed volumes on to the engines, and only those', async () => {
    const { server, client } = await pair()
    await vi.waitFor(() => { expect(client.own.calls).toContain('play 1') })
    client.own.calls.length = 0
    const volumes = (): string[] => client.own.calls.filter((text) => text.startsWith('volume'))
    server.own.playlists = [{ ...PLAYLIST, settings: { ...PLAYLIST.settings, defaultVolume: 20 }, items: [{ wallpaperId: '1', volume: 40 }, { wallpaperId: '2' }] }]
    server.own.edited()
    await vi.waitFor(() => { expect(volumes()).toEqual(['volume p', 'volume p 1']) })
  })

  it('has the server carry out what is pressed on the client', async () => {
    const { server, client } = await pair()
    await vi.waitFor(() => { expect(client.getLanSyncStatus().state).toBe('connected') })

    await client.control.userCommand('next')
    await client.control.userCommand('previous')
    await client.control.userCommand('pauseWallpapers')
    await vi.waitFor(() => { expect(client.own.paused).toBe(true) })
    expect(server.own.calls).toEqual(['next', 'previous'])
    expect(server.own.paused).toBe(true)
    expect(client.own.calls).not.toContain('next')
    expect(client.getLanSyncStatus().wallpapersPaused).toBe(true)

    await client.updateLanSync({ role: 'off' })
    expect(client.own.paused).toBe(false)
    await client.control.userCommand('next')
    expect(client.own.calls).toContain('next')
  })
})

describe('the toggles of a client', () => {
  it('go by what the server plays when this PC lacks that wallpaper', async () => {
    const { server, client } = await pair({ lacks: '1' })
    await vi.waitFor(() => { expect(client.getLanSyncStatus().state).toBe('connected') })
    client.control.userToggle()
    await vi.waitFor(() => { expect(server.own.calls).toEqual(['pause']) })

    server.own.states = [{ ...playing('1')[0], isPlaying: false }]
    server.own.showing()
    await vi.waitFor(() => { expect(client.getLanSyncStatus().serverPlayback?.isPlaying).toBe(false) })
    client.control.userToggle()
    await vi.waitFor(() => { expect(server.own.calls).toEqual(['pause', 'resume']) })
  })

  it('wake the wallpapers of the server when the engine of this PC cannot pause', async () => {
    const { server, client } = await pair({ canPause: false })
    await vi.waitFor(() => { expect(client.getLanSyncStatus().state).toBe('connected') })
    await client.control.userToggleWallpapers()
    await vi.waitFor(() => { expect(client.getLanSyncStatus().serverPlayback?.wallpapersPaused).toBe(true) })
    expect(client.getLanSyncStatus().wallpapersPaused).toBe(false)
    await client.control.userToggleWallpapers()
    await vi.waitFor(() => { expect(server.own.paused).toBe(false) })

    await client.updateLanSync({ role: 'off' })
    expect(client.getLanSyncStatus().serverPlayback).toBeNull()
  })
})

describe('a server that takes no commands', () => {
  it('ignores its clients, whose buttons then act on their own PC', async () => {
    const { server, client } = await pair()
    await vi.waitFor(() => { expect(client.getLanSyncStatus()).toMatchObject({ state: 'connected', controlsServer: true }) })
    await server.updateLanSync({ clientControl: false })
    await client.updateLanSync({ role: 'off' })
    await client.updateLanSync({ role: 'client' })
    await vi.waitFor(() => { expect(client.getLanSyncStatus()).toMatchObject({ state: 'connected', controlsServer: false }) })
    await client.control.userCommand('next')
    expect(client.own.calls).toContain('next')
    expect(server.own.calls).toEqual([])
  })

  it('leaves wallpapers paused on a client alone until its own pause changes', async () => {
    const { server, client } = await pair()
    await server.updateLanSync({ clientControl: false })
    await client.updateLanSync({ role: 'off' })
    await client.updateLanSync({ role: 'client' })
    await vi.waitFor(() => { expect(client.getLanSyncStatus()).toMatchObject({ state: 'connected', controlsServer: false }) })
    await client.control.userCommand('pauseWallpapers')
    expect(client.own.paused).toBe(true)

    server.own.states = playing('2')
    server.own.showing()
    await vi.waitFor(() => { expect(client.own.calls).toContain('play 2') })
    expect(client.own.paused).toBe(true)

    await server.control.userCommand('pauseWallpapers')
    await server.control.userCommand('resumeWallpapers')
    await vi.waitFor(() => { expect(client.own.paused).toBe(false) })
  })

  it('leaves them alone too when the connection was gone for a moment', async () => {
    const { server, client } = await pair()
    await server.updateLanSync({ clientControl: false })
    await client.updateLanSync({ role: 'off' })
    await client.updateLanSync({ role: 'client' })
    await vi.waitFor(() => { expect(client.getLanSyncStatus()).toMatchObject({ state: 'connected', controlsServer: false }) })
    await client.control.userCommand('pauseWallpapers')

    await server.updateLanSync({ name: 'renamed' })
    await vi.waitFor(() => { expect(client.getLanSyncStatus().state).toBe('error') })
    await vi.waitFor(() => { expect(client.getLanSyncStatus().state).toBe('connected') }, 5000)
    expect(client.own.paused).toBe(true)
  }, 10_000)
})

describe('search', () => {
  it('is answered on the default port too when the server has its own', async () => {
    const { server, port } = await pair()
    await vi.waitFor(() => { expect(new Set(server.own.beacons)).toEqual(new Set([LAN_DEFAULT_PORT, port])) }, 3000)
  })

  it('finds a server with another port than the one searched', async () => {
    const client = await pc('client')
    vi.doUnmock('dgram')
    vi.resetModules()
    const { discoverLanServers } = await import('./lan-sync.service')
    const search = discoverLanServers(await freePort())
    const sender = realDgram.createSocket('udp4')
    const beacon = encodeBeacon({ name: 'Den', port: 50123, playlists: 1, needsSecret: false })
    const timer = setInterval(() => { sender.send(beacon, LAN_DEFAULT_PORT, '127.0.0.1') }, 200)
    const found = await search
    clearInterval(timer)
    sender.close()
    expect(found).toContainEqual({ name: 'Den', address: '127.0.0.1', port: 50123, playlists: 1, needsSecret: false })
    expect(client.getLanSyncStatus().state).toBe('off')
  })
})
