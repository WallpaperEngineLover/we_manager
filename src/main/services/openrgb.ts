import * as net from 'net'
import { u32 } from '../utils/pkg'

/** The oldest protocol whose controller descriptions are read in full (OpenRGB 0.9) */
export const OPENRGB_PROTOCOL = 3
const HEADER = 16
const CONTROLLER_COUNT = 0
const CONTROLLER_DATA = 1
const PROTOCOL_VERSION = 40
const CLIENT_NAME = 50
const DEVICE_LIST_UPDATED = 100
const UPDATE_LEDS = 1050
const SET_CUSTOM_MODE = 1100
const MAX_PACKET = 1 << 24
const MAX_LEDS = 65535
const EMPTY_CELL = 0xffffffff
const TIMEOUT_MS = 4000

export interface OpenRgbDevice {
  index: number
  name: string
  /** one entry per led: how far along its zone it sits, 0-1 (the column on a keyboard) */
  places: number[]
}

export interface OpenRgbConnection {
  takeOver(device: OpenRgbDevice): void
  setColors(device: OpenRgbDevice, rgb: Uint8Array): void
  busy(): boolean
  close(): void
}

interface OpenRgbHandlers {
  /** on connecting, and again whenever a device comes or goes */
  onDevices: (devices: OpenRgbDevice[], protocol: number) => void
  onClose: (error: Error) => void
}

function packet(device: number, id: number, payload: Uint8Array = Buffer.alloc(0)): Buffer {
  const header = Buffer.alloc(HEADER)
  header.write('ORGB', 'latin1')
  header.writeUInt32LE(device, 4)
  header.writeUInt32LE(id, 8)
  header.writeUInt32LE(payload.length, 12)
  return Buffer.concat([header, payload])
}

function colorsPacket(device: number, rgb: Uint8Array): Buffer {
  const leds = rgb.length / 3
  const payload = Buffer.alloc(6 + leds * 4)
  payload.writeUInt32LE(payload.length, 0)
  payload.writeUInt16LE(leds, 4)
  for (let led = 0; led < leds; led++) payload.set(rgb.subarray(led * 3, led * 3 + 3), 6 + led * 4)
  return packet(device, UPDATE_LEDS, payload)
}

class Reader {
  // the size and the type come before the name
  private at = 8
  constructor(private readonly bytes: Buffer) {}

  u16(): number {
    this.at += 2
    return this.bytes.readUInt16LE(this.at - 2)
  }
  u32(): number {
    this.at += 4
    return this.bytes.readUInt32LE(this.at - 4)
  }
  skip(count: number): void {
    this.at += count
  }
  text(): string {
    const length = this.u16()
    this.at += length
    return this.bytes.subarray(this.at - length, this.at).toString('utf8').replace(/\0+$/, '')
  }
}

const along = (at: number, count: number): number => (count > 1 ? at / (count - 1) : 0.5)

function zonePlaces(reader: Reader): number[] {
  reader.text()
  // type, smallest and largest size
  reader.skip(12)
  const leds = reader.u32()
  const matrixBytes = reader.u16()
  if (leds > MAX_LEDS) throw new RangeError('too many leds')
  const places = Array.from({ length: leds }, (_, led) => along(led, leds))
  if (matrixBytes === 0) return places
  const height = reader.u32()
  const width = reader.u32()
  if (height * width > MAX_LEDS + 1) throw new RangeError('matrix too large')
  for (let cell = 0; cell < height * width; cell++) {
    const led = reader.u32()
    if (led !== EMPTY_CELL && led < leds) places[led] = along(cell % width, width)
  }
  return places
}

function readPlaces(reader: Reader): number[] {
  // vendor, description, version, serial, location
  for (let i = 0; i < 5; i++) reader.text()
  const modes = reader.u16()
  reader.skip(4)
  for (let mode = 0; mode < modes; mode++) {
    reader.text()
    reader.skip(4 * 12)
    reader.skip(reader.u16() * 4)
  }
  const places: number[] = []
  for (let zone = reader.u16(); zone > 0; zone--) for (const place of zonePlaces(reader)) places.push(place)
  if (places.length > MAX_LEDS) throw new RangeError('too many leds')
  return places
}

function readDevice(index: number, payload: Buffer, protocol: number): OpenRgbDevice {
  const reader = new Reader(payload)
  const name = reader.text()
  if (protocol < OPENRGB_PROTOCOL) return { index, name, places: [] }
  try {
    return { index, name, places: readPlaces(reader) }
  } catch (err) {
    console.warn(`[LEDs] Could not read the leds of ${name}:`, (err as Error).message)
    return { index, name, places: [] }
  }
}

class PacketStream {
  private pending = Buffer.alloc(0)

  push(chunk: Buffer): void {
    this.pending = Buffer.concat([this.pending, chunk])
  }

  /** null until a whole packet is there */
  next(): { id: number; payload: Buffer } | null {
    const { pending } = this
    if (pending.length < HEADER) return null
    const end = HEADER + pending.readUInt32LE(12)
    if (pending.toString('latin1', 0, 4) !== 'ORGB' || end > HEADER + MAX_PACKET) throw new Error('not an OpenRGB server')
    if (pending.length < end) return null
    this.pending = pending.subarray(end)
    return { id: pending.readUInt32LE(8), payload: pending.subarray(HEADER, end) }
  }
}

interface ListingHooks {
  send: (bytes: Buffer) => void
  onStart: () => void
  onDone: OpenRgbHandlers['onDevices']
}

/** asks for one device after the other, and again from the start when the list changed meanwhile */
function deviceListing({ send, onStart, onDone }: ListingHooks) {
  // servers from before protocol 1 do not answer the question
  let protocol = 0
  let expected = 0
  let listing = true
  let stale = false
  let devices: OpenRgbDevice[] = []

  function start(): void {
    onStart()
    listing = true
    stale = false
    devices = []
    send(packet(0, CONTROLLER_COUNT))
  }

  function nextDevice(): void {
    if (devices.length < expected) {
      send(packet(devices.length, CONTROLLER_DATA, u32(OPENRGB_PROTOCOL)))
      return
    }
    listing = false
    if (stale) start()
    else onDone(devices, protocol)
  }

  function handle(id: number, payload: Buffer): void {
    if (id === PROTOCOL_VERSION) protocol = Math.min(payload.readUInt32LE(0), OPENRGB_PROTOCOL)
    else if (id === CONTROLLER_COUNT) {
      expected = payload.readUInt32LE(0)
      nextDevice()
    } else if (id === CONTROLLER_DATA) {
      devices.push(readDevice(devices.length, payload, protocol))
      nextDevice()
    } else if (id === DEVICE_LIST_UPDATED) {
      if (listing) stale = true
      else start()
    }
  }

  return { start, handle, running: () => listing }
}

export function connectOpenRgb(server: string, handlers: OpenRgbHandlers, timeoutMs = TIMEOUT_MS): OpenRgbConnection {
  const [host, port = '6742'] = server.split(':')
  const socket = net.connect({ host, port: Number(port) })
  const packets = new PacketStream()
  let closed = false
  let timer: NodeJS.Timeout | undefined

  function giveUpLater(): void {
    clearTimeout(timer)
    timer = setTimeout(() => { fail(new Error('timeout')) }, timeoutMs)
  }

  function release(): void {
    closed = true
    clearTimeout(timer)
    socket.destroy()
  }

  function fail(error: Error): void {
    if (closed) return
    release()
    handlers.onClose(error)
  }

  function send(bytes: Buffer): void {
    if (!closed) socket.write(bytes)
  }

  const listing = deviceListing({
    send,
    onStart: giveUpLater,
    onDone: (devices, protocol) => {
      clearTimeout(timer)
      handlers.onDevices(devices, protocol)
    }
  })

  function receive(chunk: Buffer): void {
    packets.push(chunk)
    try {
      for (let next = packets.next(); next; next = packets.next()) {
        if (closed) return
        listing.handle(next.id, next.payload)
      }
    } catch (err) {
      fail(err as Error)
    }
  }

  giveUpLater()
  socket.setNoDelay(true)
  socket.on('connect', () => {
    send(packet(0, PROTOCOL_VERSION, u32(OPENRGB_PROTOCOL)))
    send(packet(0, CLIENT_NAME, Buffer.from('we-manager\0')))
    listing.start()
  })
  socket.on('data', receive)
  socket.on('error', fail)
  socket.on('close', () => { fail(new Error('closed')) })

  return {
    takeOver: ({ index }) => { send(packet(index, SET_CUSTOM_MODE)) },
    setColors: ({ index }, rgb) => { send(colorsPacket(index, rgb)) },
    // the indexes move when a device goes: a color sent before the new list is here could reach one that is left alone
    busy: () => listing.running() || socket.writableNeedDrain,
    close: release
  }
}

/** The devices of an OpenRGB server by name, only read: no device is taken over */
export function listOpenRgbDevices(server: string, timeoutMs = TIMEOUT_MS): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const connection = connectOpenRgb(server, {
      onDevices: (devices) => {
        connection.close()
        resolve([...new Set(devices.map(({ name }) => name))].filter(Boolean).sort((a, b) => a.localeCompare(b)))
      },
      onClose: reject
    }, timeoutMs)
  })
}
