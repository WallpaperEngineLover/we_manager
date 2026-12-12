export interface ImageHeader {
  format: 'png' | 'jpeg'
  width: number
  height: number
  /** the EXIF orientation of a jpeg, 1 is upright */
  orientation: number
}

export const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

function exifOrientation(segment: Buffer): number {
  if (segment.length < 14 || segment.toString('latin1', 0, 6) !== 'Exif\0\0') return 1
  const tiff = segment.subarray(6)
  const little = tiff.toString('latin1', 0, 2) === 'II'
  const u16 = (at: number): number => (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at))
  const ifd = little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4)
  if (ifd + 2 > tiff.length) return 1
  for (let entry = ifd + 2, left = u16(ifd); left > 0 && entry + 12 <= tiff.length; entry += 12, left--) {
    if (u16(entry) !== 0x0112) continue
    const value = u16(entry + 8)
    return value >= 1 && value <= 8 ? value : 1
  }
  return 1
}

function jpegHeader(data: Buffer): ImageHeader | null {
  let orientation = 1
  let at = 2
  while (at + 4 <= data.length) {
    if (data[at] !== 0xff) return null
    const marker = data[at + 1]
    if (marker === 0xff) {
      at += 1
      continue
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      at += 2
      continue
    }
    if (marker === 0xd9 || marker === 0xda) return null
    const length = data.readUInt16BE(at + 2)
    if (marker === 0xe1 && orientation === 1) orientation = exifOrientation(data.subarray(at + 4, at + 2 + length))
    const startOfFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
    if (startOfFrame) {
      if (at + 9 > data.length) return null
      return { format: 'jpeg', height: data.readUInt16BE(at + 5), width: data.readUInt16BE(at + 7), orientation }
    }
    at += 2 + length
  }
  return null
}

export function readImageHeader(data: Buffer): ImageHeader | null {
  if (data.length >= 24 && data.subarray(0, 8).equals(PNG_SIGNATURE) && data.toString('latin1', 12, 16) === 'IHDR') {
    return { format: 'png', width: data.readUInt32BE(16), height: data.readUInt32BE(20), orientation: 1 }
  }
  return data.length >= 4 && data[0] === 0xff && data[1] === 0xd8 ? jpegHeader(data) : null
}
