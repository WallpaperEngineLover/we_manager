import * as net from 'net'
import { afterEach, describe, expect, it } from 'vitest'
import type { LanMessage, LanPlaybackSnapshot } from '@shared/lanSync'
import { connectLanClient, startLanServer, type LanClient, type LanServer } from './lan-sync-net'

const idle: LanPlaybackSnapshot = { playlistId: null, isPlaying: false, currentItemId: null }

let server: LanServer | null = null
let client: LanClient | null = null

afterEach(async () => {
  client?.close()
  client = null
  await server?.close()
  server = null
})

function waitFor(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const started = Date.now()
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (check()) return resolve()
      if (Date.now() - started > timeoutMs) return reject(new Error('timed out'))
      setTimeout(tick, 10)
    }
    tick()
  })
}

async function startTestServer(secret = '', helloTimeoutMs?: number) {
  return startLanServer({
    port: 0,
    secret,
    playlists: () => [],
    playback: () => idle,
    onClientCount: () => {},
    helloTimeoutMs
  })
}

describe('LAN sync connection', () => {
  it('sends the welcome with playlists and playback to a client with the right secret', async () => {
    server = await startTestServer('hunter2')
    const received: LanMessage[] = []
    client = connectLanClient({
      host: '127.0.0.1',
      port: server.port,
      secret: 'hunter2',
      onMessage: (m) => received.push(m),
      onClose: () => {}
    })
    await waitFor(() => received.some((m) => m.type === 'welcome'))
    const welcome = received.find((m) => m.type === 'welcome')
    expect(welcome).toMatchObject({ type: 'welcome', playback: idle })
  })

  it('drops a socket that never says hello', async () => {
    server = await startTestServer('', 100)
    const silent = net.connect(server.port, '127.0.0.1')
    silent.on('error', () => {})
    await new Promise<void>((done) => silent.on('close', () => done()))
    expect(silent.destroyed).toBe(true)
  })

  it('keeps a client that said hello past the hello deadline', async () => {
    server = await startTestServer('', 100)
    const received: LanMessage[] = []
    let closedWith = ''
    client = connectLanClient({
      host: '127.0.0.1',
      port: server.port,
      secret: '',
      onMessage: (m) => received.push(m),
      onClose: (reason) => {
        closedWith = reason
      }
    })
    await waitFor(() => received.some((m) => m.type === 'welcome'))
    await new Promise((done) => setTimeout(done, 250))
    expect(closedWith).toBe('')
  })

  it('refuses a client with the wrong secret', async () => {
    server = await startTestServer('hunter2')
    let closedWith = ''
    client = connectLanClient({
      host: '127.0.0.1',
      port: server.port,
      secret: 'wrong',
      onMessage: () => {},
      onClose: (reason) => {
        closedWith = reason
      }
    })
    await waitFor(() => closedWith !== '')
    expect(closedWith).toBe('secret')
  })

  it('takes a client that sends a password when it asks for none', async () => {
    server = await startTestServer()
    const received: LanMessage[] = []
    client = connectLanClient({ host: '127.0.0.1', port: server.port, secret: 'of another server', onMessage: (m) => received.push(m), onClose: () => {} })
    await waitFor(() => received.length > 0)
    expect(received[0].type).toBe('welcome')
  })

  it('gives up on a server that accepts the connection but never answers', async () => {
    const silent = net.createServer((socket) => socket.on('data', () => {}))
    await new Promise<void>((done) => silent.listen(0, '127.0.0.1', () => done()))
    const port = (silent.address() as net.AddressInfo).port
    let closedWith = ''
    client = connectLanClient({
      host: '127.0.0.1',
      port,
      secret: '',
      helloTimeoutMs: 100,
      onMessage: () => {},
      onClose: (reason) => {
        closedWith = reason
      }
    })
    await waitFor(() => closedWith !== '')
    expect(closedWith).toBe('timeout')
    await new Promise<void>((done) => silent.close(() => done()))
  })

  it('reaches the clients through broadcast', async () => {
    server = await startTestServer()
    const received: LanMessage[] = []
    client = connectLanClient({
      host: '127.0.0.1',
      port: server.port,
      secret: '',
      onMessage: (m) => received.push(m),
      onClose: () => {}
    })
    await waitFor(() => received.some((m) => m.type === 'welcome'))
    server.broadcast({ type: 'playback', playback: { playlistId: 'p', isPlaying: true, currentItemId: '7' } })
    await waitFor(() => received.some((m) => m.type === 'playback'))
    expect(received.find((m) => m.type === 'playback')).toMatchObject({ playback: { playlistId: 'p' } })
  })

  it('neither offers nor takes commands without a handler', async () => {
    server = await startTestServer()
    const received: LanMessage[] = []
    client = connectLanClient({ host: '127.0.0.1', port: server.port, secret: '', onMessage: (m) => received.push(m), onClose: () => {} })
    await waitFor(() => received.length > 0)
    expect(received[0]).not.toHaveProperty('commands')
    client.send({ type: 'command', command: 'next' })
    server.broadcast({ type: 'upcoming', itemId: '5' })
    await waitFor(() => received.length > 1)
  })

  it('takes commands from a client that said hello, and from no other', async () => {
    const commands: string[] = []
    server = await startLanServer({
      port: 0,
      secret: 'hunter2',
      playlists: () => [],
      playback: () => idle,
      onCommand: (command) => commands.push(command),
      onClientCount: () => {}
    })
    const stranger = net.connect(server.port, '127.0.0.1')
    stranger.on('error', () => {})
    stranger.write(JSON.stringify({ type: 'command', command: 'previous' }) + '\n')

    const received: LanMessage[] = []
    client = connectLanClient({ host: '127.0.0.1', port: server.port, secret: 'hunter2', onMessage: (m) => received.push(m), onClose: () => {} })
    await waitFor(() => received.some((m) => m.type === 'welcome'))
    expect(received[0]).toMatchObject({ commands: true })
    client.send({ type: 'command', command: 'next' })
    await waitFor(() => commands.length > 0)
    expect(commands).toEqual(['next'])
    stranger.destroy()
  })
})
