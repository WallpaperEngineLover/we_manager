import * as net from 'net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { connectOpenRgb, listOpenRgbDevices, type OpenRgbDevice } from './openrgb'

let server: net.Server | null = null
const ids: number[] = []

function reply(device: number, id: number, payload: Buffer): Buffer {
  const header = Buffer.alloc(16)
  header.write('ORGB')
  header.writeUInt32LE(device, 4)
  header.writeUInt32LE(id, 8)
  header.writeUInt32LE(payload.length, 12)
  return Buffer.concat([header, payload])
}

function controller(name: string): Buffer {
  const text = Buffer.from(`${name}\0`)
  const head = Buffer.alloc(10)
  head.writeUInt16LE(text.length, 8)
  return Buffer.concat([head, text, Buffer.alloc(40)])
}

/** Answers in small pieces, the way a slow connection would */
async function serve(names: string[]): Promise<string> {
  server = net.createServer((socket) => {
    let pending = Buffer.alloc(0)
    const send = (bytes: Buffer): void => {
      for (let i = 0; i < bytes.length; i += 7) socket.write(bytes.subarray(i, i + 7))
    }
    socket.on('error', () => {})
    socket.on('data', (chunk: Buffer) => {
      pending = Buffer.concat([pending, chunk])
      while (pending.length >= 16 && pending.length >= 16 + pending.readUInt32LE(12)) {
        const device = pending.readUInt32LE(4)
        const id = pending.readUInt32LE(8)
        pending = pending.subarray(16 + pending.readUInt32LE(12))
        ids.push(id)
        const count = Buffer.alloc(4)
        count.writeUInt32LE(names.length)
        if (id === 0) send(reply(0, 0, count))
        if (id === 1) send(reply(device, 1, controller(names[device])))
      }
    })
  })
  await new Promise<void>((done) => server!.listen(0, '127.0.0.1', () => done()))
  return `127.0.0.1:${(server.address() as net.AddressInfo).port}`
}

afterEach(async () => {
  ids.length = 0
  await new Promise((done) => (server ? server.close(done) : done(null)))
  server = null
})

describe('devices of an OpenRGB server', () => {
  it('lists every name once and writes to no device', async () => {
    expect(await listOpenRgbDevices(await serve(['Tastatur Ä', 'Logitech G733', 'Logitech G733']))).toEqual(['Logitech G733', 'Tastatur Ä'])
    expect(ids.every((id) => [0, 1, 40, 50].includes(id))).toBe(true)
  })

  it('knows a server without devices, and fails without a server', async () => {
    const address = await serve([])
    expect(await listOpenRgbDevices(address)).toEqual([])
    await new Promise((done) => server!.close(done))
    server = null
    await expect(listOpenRgbDevices(address)).rejects.toThrow('ECONNREFUSED')
  })
})

describe('leds of a device', () => {
  const text = (value: string) => {
    const bytes = Buffer.from(`${value}\0`)
    const length = Buffer.alloc(2)
    length.writeUInt16LE(bytes.length)
    return Buffer.concat([length, bytes])
  }
  const u16 = (value: number) => Buffer.from([value & 255, value >> 8])
  const u32 = (...values: number[]) => {
    const bytes = Buffer.alloc(values.length * 4)
    values.forEach((value, i) => bytes.writeUInt32LE(value >>> 0, i * 4))
    return bytes
  }
  const keyboard = Buffer.concat([
    u32(0, 5), text('Keys'), ...['v', 'd', '1', 's', 'l'].map(text),
    u16(1), u32(0), text('Direct'), Buffer.alloc(48), u16(1), u32(0),
    u16(2),
    text('Grid'), u32(2, 3, 3, 3), u16(8 + 24), u32(2, 3), u32(0, 0xffffffff, 1, 2, 0xffffffff, 0xffffffff),
    text('Strip'), u32(1, 2, 2, 2), u16(0)
  ])

  it('are not written to while the server lists its devices again', async () => {
    let answer = true
    let peer: net.Socket | null = null
    server = net.createServer((socket) => {
      peer = socket
      let pending = Buffer.alloc(0)
      socket.on('error', () => {})
      socket.on('data', (chunk: Buffer) => {
        pending = Buffer.concat([pending, chunk])
        while (pending.length >= 16 && pending.length >= 16 + pending.readUInt32LE(12)) {
          const id = pending.readUInt32LE(8)
          pending = pending.subarray(16 + pending.readUInt32LE(12))
          if (id === 40) socket.write(reply(0, 40, u32(3)))
          else if (id === 0 && answer) socket.write(reply(0, 0, u32(1)))
          else if (id === 1) socket.write(reply(0, 1, keyboard))
        }
      })
    })
    await new Promise<void>((done) => server!.listen(0, '127.0.0.1', () => done()))
    const onDevices = vi.fn<(devices: OpenRgbDevice[]) => void>()
    const onClose = vi.fn<(error: Error) => void>()
    const connection = connectOpenRgb(`127.0.0.1:${(server.address() as net.AddressInfo).port}`, { onDevices, onClose }, 200)
    await vi.waitFor(() => { expect(onDevices).toHaveBeenCalledOnce() })
    expect(connection.busy()).toBe(false)

    peer!.write(reply(0, 100, Buffer.alloc(0)))
    await vi.waitFor(() => { expect(onDevices).toHaveBeenCalledTimes(2) })
    expect(connection.busy()).toBe(false)

    answer = false
    peer!.write(reply(0, 100, Buffer.alloc(0)))
    await vi.waitFor(() => { expect(connection.busy()).toBe(true) })
    await vi.waitFor(() => { expect(onClose).toHaveBeenCalledOnce() })
  })

  it('are placed by column or along the strip, and get their colors', async () => {
    const written: { id: number; payload: Buffer }[] = []
    server = net.createServer((socket) => {
      let pending = Buffer.alloc(0)
      socket.on('error', () => {})
      socket.on('data', (chunk: Buffer) => {
        pending = Buffer.concat([pending, chunk])
        while (pending.length >= 16 && pending.length >= 16 + pending.readUInt32LE(12)) {
          const id = pending.readUInt32LE(8)
          const payload = pending.subarray(16, 16 + pending.readUInt32LE(12))
          pending = pending.subarray(16 + payload.length)
          if (id === 40) socket.write(reply(0, 40, u32(5)))
          else if (id === 0) socket.write(reply(0, 0, u32(1)))
          else if (id === 1) socket.write(reply(0, 1, keyboard))
          else written.push({ id, payload: Buffer.from(payload) })
        }
      })
    })
    await new Promise<void>((done) => server!.listen(0, '127.0.0.1', () => done()))
    let found: OpenRgbDevice[] = []
    let protocol = 0
    const connection = connectOpenRgb(`127.0.0.1:${(server.address() as net.AddressInfo).port}`, {
      onDevices: (devices, version) => {
        found = devices
        protocol = version
      },
      onClose: () => {}
    })
    await vi.waitFor(() => { expect(found).toHaveLength(1) })
    expect(protocol).toBe(3)
    expect(found[0]).toEqual({ index: 0, name: 'Keys', places: [0, 1, 0, 0, 1] })

    connection.takeOver(found[0])
    connection.setColors(found[0], new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]))
    await vi.waitFor(() => { expect(written.map(({ id }) => id)).toEqual([50, 1100, 1050]) })
    const update = written[2].payload
    expect([update.readUInt32LE(0), update.readUInt16LE(4)]).toEqual([26, 5])
    expect([...update.subarray(6, 14)]).toEqual([1, 2, 3, 0, 4, 5, 6, 0])
    connection.close()
  })
})
