import * as net from 'net'
import type { Playlist } from '@shared/types'
import { LAN_SYNC_PROTOCOL, LineReader, encodeLine, type LanCommand, type LanMessage, type LanPlaybackSnapshot, type LanVideoPosition } from '@shared/lanSync'

interface LanServerOptions {
  port: number
  secret: string
  playlists: () => Playlist[]
  playback: () => LanPlaybackSnapshot
  position?: () => LanVideoPosition | null
  onCommand?: (command: LanCommand) => void
  onClientCount: (count: number) => void
  helloTimeoutMs?: number
}

export interface LanServer {
  port: number
  broadcast(message: LanMessage): void
  close(): Promise<void>
}

interface Peer {
  socket: net.Socket
  authed: boolean
  helloTimer: NodeJS.Timeout
}

const HELLO_TIMEOUT_MS = 10000
// a server only ever reads hello and command lines, so a peer that has not said one yet cannot make it hold much
const SERVER_LINE_CHARS = 64 * 1024
const MAX_PEERS = 64
// a server that went away without closing (power cut, cable) is noticed by TCP keepalive probes
const KEEPALIVE_MS = 5000

function write(socket: net.Socket, message: LanMessage): void {
  if (!socket.destroyed) socket.write(encodeLine(message))
}

function readLines(socket: net.Socket, reader: LineReader, onMessage: (message: LanMessage) => boolean | void, onBadStream: () => void): void {
  socket.on('data', (chunk) => {
    let messages: LanMessage[]
    try {
      messages = reader.push(chunk)
    } catch {
      onBadStream()
      return
    }
    for (const message of messages) {
      if (onMessage(message) === false) return
    }
  })
}

export function startLanServer(options: LanServerOptions): Promise<LanServer> {
  const peers = new Set<Peer>()
  const authedCount = () => [...peers].filter((p) => p.authed).length

  function refuse(peer: Peer, reason: 'protocol' | 'secret'): void {
    write(peer.socket, { type: 'denied', reason })
    peer.socket.end()
  }

  function handle(peer: Peer, message: LanMessage): void {
    if (peer.authed) {
      if (message.type === 'command') options.onCommand?.(message.command)
      return
    }
    if (message.type !== 'hello') return
    if (message.protocol !== LAN_SYNC_PROTOCOL) return refuse(peer, 'protocol')
    // one that asks for none takes a client that still sends another server's
    if (options.secret && message.secret !== options.secret) return refuse(peer, 'secret')
    peer.authed = true
    clearTimeout(peer.helloTimer)
    write(peer.socket, {
      type: 'welcome',
      playlists: options.playlists(),
      playback: options.playback(),
      position: options.position?.() ?? undefined,
      commands: options.onCommand !== undefined
    })
    options.onClientCount(authedCount())
  }

  function accept(socket: net.Socket): void {
    socket.setNoDelay(true)
    socket.setKeepAlive(true, KEEPALIVE_MS)
    const peer: Peer = {
      socket,
      authed: false,
      helloTimer: setTimeout(() => socket.destroy(), options.helloTimeoutMs ?? HELLO_TIMEOUT_MS)
    }
    peers.add(peer)

    const drop = () => {
      clearTimeout(peer.helloTimer)
      if (!peers.delete(peer)) return
      options.onClientCount(authedCount())
    }
    readLines(socket, new LineReader(SERVER_LINE_CHARS), (message) => handle(peer, message), () => socket.destroy())
    socket.on('error', drop)
    socket.on('close', drop)
  }

  const server = net.createServer(accept)
  server.maxConnections = MAX_PEERS

  function serve(): LanServer {
    return {
      port: (server.address() as net.AddressInfo).port,
      broadcast(message) {
        let line: string | null = null
        for (const peer of peers) {
          if (!peer.authed || peer.socket.destroyed) continue
          line ??= encodeLine(message)
          peer.socket.write(line)
        }
      },
      close() {
        for (const peer of peers) peer.socket.destroy()
        peers.clear()
        return new Promise((done) => server.close(() => done()))
      }
    }
  }

  return new Promise((resolve, reject) => {
    const listen = (host: string, onError: (error: Error) => void) => {
      server.once('error', onError)
      server.listen({ port: options.port, host }, () => {
        server.off('error', onError)
        // an accept failure (too many open files) would otherwise end the app as an unhandled event
        server.on('error', (error) => { console.warn('[LAN sync] server error:', error.message) })
        resolve(serve())
      })
    }
    // a host with IPv6 switched off cannot listen on '::'
    listen('::', () => listen('0.0.0.0', reject))
  })
}

interface LanClientOptions {
  host: string
  port: number
  secret: string
  helloTimeoutMs?: number
  onMessage: (message: LanMessage) => void
  onClose: (reason: string) => void
}

export interface LanClient {
  send(message: LanMessage): void
  close(): void
}

export function connectLanClient(options: LanClientOptions): LanClient {
  const socket = net.connect({ host: options.host, port: options.port })
  let closed = false

  const release = () => {
    closed = true
    clearTimeout(helloTimer)
    socket.destroy()
  }

  const finish = (reason: string) => {
    if (closed) return
    release()
    options.onClose(reason)
  }

  const helloTimer = setTimeout(() => finish('timeout'), options.helloTimeoutMs ?? HELLO_TIMEOUT_MS)

  socket.setNoDelay(true)
  socket.setKeepAlive(true, KEEPALIVE_MS)
  socket.on('connect', () => {
    socket.write(encodeLine({ type: 'hello', protocol: LAN_SYNC_PROTOCOL, secret: options.secret }))
  })
  readLines(
    socket,
    new LineReader(),
    (message) => {
      if (closed) return false
      if (message.type === 'denied') {
        finish(message.reason)
        return false
      }
      if (message.type === 'welcome') clearTimeout(helloTimer)
      options.onMessage(message)
    },
    () => finish('protocol')
  )
  socket.on('error', (error) => finish(error.message))
  socket.on('close', () => finish('closed'))

  return {
    send(message) {
      write(socket, message)
    },
    close() {
      if (!closed) release()
    }
  }
}
