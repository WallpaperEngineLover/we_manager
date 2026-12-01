import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { parseRange, rangeResponse } from './rangeResponse'

describe('parseRange', () => {
  it('reads closed, open and suffix ranges', () => {
    expect(parseRange('bytes=0-99', 1000)).toEqual({ start: 0, end: 99 })
    expect(parseRange('bytes=500-', 1000)).toEqual({ start: 500, end: 999 })
    expect(parseRange('bytes=-100', 1000)).toEqual({ start: 900, end: 999 })
  })

  it('clamps the end to the file', () => {
    expect(parseRange('bytes=900-5000', 1000)).toEqual({ start: 900, end: 999 })
    expect(parseRange('bytes=-5000', 1000)).toEqual({ start: 0, end: 999 })
  })

  it('reports a start behind the end of the file', () => {
    expect(parseRange('bytes=1000-', 1000)).toBe('unsatisfiable')
    expect(parseRange('bytes=-0', 1000)).toBe('unsatisfiable')
    expect(parseRange('bytes=-5', 0)).toBe('unsatisfiable')
  })

  it('leaves what it cannot answer to the caller', () => {
    expect(parseRange(null, 1000)).toBeNull()
    expect(parseRange('bytes=0-10,20-30', 1000)).toBeNull()
    expect(parseRange('items=0-10', 1000)).toBeNull()
    expect(parseRange('bytes=-', 1000)).toBeNull()
    expect(parseRange('bytes=500-100', 1000)).toBeNull()
  })
})

describe('rangeResponse', () => {
  let dir: string
  let file: string
  const bytes = Buffer.from(Array.from({ length: 1_000_000 }, (_, i) => i % 251))

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'range-'))
    file = path.join(dir, 'clip.mp4')
    fs.writeFileSync(file, bytes)
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('answers a partial request with 206 and exactly those bytes', async () => {
    const res = await rangeResponse(file, 'bytes=300000-599999', { 'Access-Control-Allow-Origin': '*' })
    expect(res?.status).toBe(206)
    expect(res?.headers.get('content-range')).toBe('bytes 300000-599999/1000000')
    expect(res?.headers.get('content-length')).toBe('300000')
    expect(res?.headers.get('content-type')).toBe('video/mp4')
    expect(res?.headers.get('accept-ranges')).toBe('bytes')
    expect(res?.headers.get('access-control-allow-origin')).toBe('*')
    expect(Buffer.from(await res!.arrayBuffer()).equals(bytes.subarray(300000, 600000))).toBe(true)
  })

  it('serves an open range to the end', async () => {
    const res = await rangeResponse(file, 'bytes=999000-', {})
    expect(res?.headers.get('content-range')).toBe('bytes 999000-999999/1000000')
    expect(Buffer.from(await res!.arrayBuffer()).equals(bytes.subarray(999000))).toBe(true)
  })

  it('refuses a range behind the end with 416', async () => {
    const res = await rangeResponse(file, 'bytes=2000000-', {})
    expect(res?.status).toBe(416)
    expect(res?.headers.get('content-range')).toBe('bytes */1000000')
  })

  it('returns null when the header is not one range', async () => {
    expect(await rangeResponse(file, 'bytes=0-1,5-6', {})).toBeNull()
  })

  it('rejects for a missing file', async () => {
    await expect(rangeResponse(path.join(dir, 'gone.mp4'), 'bytes=0-', {})).rejects.toThrow('ENOENT')
  })

  it('lets go of the file when the player drops the request', async () => {
    const res = await rangeResponse(file, 'bytes=0-', {})
    const reader = res!.body!.getReader()
    expect((await reader.read()).done).toBe(false)
    await expect(reader.cancel()).resolves.toBeUndefined()
  })
})
