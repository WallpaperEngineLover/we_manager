import { describe, expect, it } from 'vitest'
import { readImageHeader } from './imageHeader'
import { exifSegment, jpegBytes, pngBytes } from '../test-utils/pictures'

describe('readImageHeader', () => {
  it('reads a png', () => {
    expect(readImageHeader(pngBytes(640, 480))).toEqual({ format: 'png', width: 640, height: 480, orientation: 1 })
  })

  it('reads a jpeg and its EXIF orientation in either byte order', () => {
    expect(readImageHeader(jpegBytes(1920, 1080))).toEqual({ format: 'jpeg', width: 1920, height: 1080, orientation: 1 })
    expect(readImageHeader(jpegBytes(40, 30, exifSegment(6, true)))?.orientation).toBe(6)
    expect(readImageHeader(jpegBytes(40, 30, exifSegment(8, false)))?.orientation).toBe(8)
  })

  it('gives up on anything else, a cut file included', () => {
    expect(readImageHeader(Buffer.from('GIF89a'))).toBeNull()
    expect(readImageHeader(Buffer.alloc(0))).toBeNull()
    expect(readImageHeader(jpegBytes(40, 30).subarray(0, 6))).toBeNull()
    expect(readImageHeader(jpegBytes(40, 30, exifSegment(6, true).subarray(0, 12)))).toBeNull()
  })
})
