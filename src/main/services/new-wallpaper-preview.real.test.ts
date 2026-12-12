import { spawnSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { readImageHeader } from '../utils/imageHeader'
import { exifSegment } from '../test-utils/pictures'

const decoded = vi.hoisted(() => [] as Buffer[])

vi.mock('electron', () => {
  const image = {
    isEmpty: () => false,
    getSize: () => ({ width: 512, height: 512 }),
    crop: () => image,
    resize: () => image,
    toJPEG: () => Buffer.from('jpeg')
  }
  return { nativeImage: { createFromBuffer: (data: Buffer) => { decoded.push(data); return image } } }
})
vi.mock('../i18n', () => ({ t: (key: string) => key }))
vi.mock('../utils/ffmpegDir', () => ({ getFfmpegDir: () => '/nonexistent' }))
vi.mock('../utils/paths', () => ({ getDataPath: () => '/nonexistent' }))

const { uprightImage, videoFrame, pickedPreview, squarePreview } = await import('./new-wallpaper-preview')

const usable = ['ffmpeg', 'ffprobe'].every((bin) => spawnSync(bin, ['-version'], { stdio: 'ignore' }).status === 0)

let dir = ''
const file = (name: string): string => path.join(dir, name)

function ffmpeg(args: string[]): Buffer {
  const run = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...args], { maxBuffer: 32 * 1024 * 1024 })
  if (run.status !== 0) throw new Error(`ffmpeg ${args.join(' ')}: ${run.stderr.toString()}`)
  return run.stdout
}

// the four quadrants from the top left, row by row
function quadrants(picture: string): string {
  const header = readImageHeader(fs.readFileSync(picture))!
  const pixels = ffmpeg(['-noautorotate', '-i', picture, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])
  return [[1, 1], [3, 1], [1, 3], [3, 3]]
    .map(([x, y]) => {
      const at = (Math.floor((header.height * y) / 4) * header.width + Math.floor((header.width * x) / 4)) * 3
      const [r, g, b] = [pixels[at], pixels[at + 1], pixels[at + 2]].map((value) => value > 128)
      return r && g && b ? 'W' : r ? 'R' : g ? 'G' : 'B'
    })
    .join('')
}

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'upright-'))
  if (!usable) return
  const colors = ['red', 'lime', 'blue', 'white'].map((color, i) => `color=${color}:s=64x32[c${i}]`).join(';')
  ffmpeg(['-f', 'lavfi', '-i', 'color=black:s=2x2', '-filter_complex', `${colors};[c0][c1]hstack[t];[c2][c3]hstack[u];[t][u]vstack`, '-frames:v', '1', '-update', '1', '-q:v', '2', file('stored.jpg')])
})

afterAll(() => { fs.rmSync(dir, { recursive: true, force: true }) })

describe.skipIf(!usable)('with the real ffmpeg', () => {
  // what EXIF says each orientation shows of the stored quadrants R G / B W
  const shown: [number, string, number][] = [[2, 'GRWB', 128], [3, 'WBGR', 128], [4, 'BWRG', 128], [5, 'RBGW', 64], [6, 'BRWG', 64], [7, 'WGBR', 64], [8, 'GWRB', 64]]

  it.each(shown)('turns a jpeg with orientation %i upright', async (orientation, expected, width) => {
    const stored = fs.readFileSync(file('stored.jpg'))
    const source = file(`o${orientation}.jpg`)
    fs.writeFileSync(source, Buffer.concat([stored.subarray(0, 2), exifSegment(orientation, true), stored.subarray(2)]))
    const out = fs.mkdtempSync(path.join(dir, 'out-'))

    const result = await uprightImage(source, out)

    expect(result.file).not.toBe(source)
    expect(result.header.width).toBe(width)
    expect(quadrants(result.file)).toBe(expected)
    // a viewer must not turn it a second time
    expect(readImageHeader(fs.readFileSync(result.file))?.orientation).toBe(1)
  })

  it('leaves an upright picture alone and converts other formats to png', async () => {
    expect((await uprightImage(file('stored.jpg'), dir)).file).toBe(file('stored.jpg'))
    ffmpeg(['-i', file('stored.jpg'), file('stored.bmp')])
    const converted = await uprightImage(file('stored.bmp'), dir)
    expect(converted.header).toMatchObject({ format: 'png', width: 128, height: 64 })
  })

  it('takes a square frame of a video and keeps a small gif as it is', async () => {
    ffmpeg(['-f', 'lavfi', '-i', 'testsrc=s=160x120:d=1:r=10', '-c:v', 'mpeg4', file('clip.mp4')])
    await videoFrame(file('clip.mp4'), 0.3, file('frame.png'))
    expect(readImageHeader(fs.readFileSync(file('frame.png')))).toMatchObject({ width: 120, height: 120 })

    ffmpeg(['-f', 'lavfi', '-i', 'testsrc=s=32x32:d=1:r=5', file('anim.gif')])
    const kept = await pickedPreview(file('anim.gif'), dir, 'preview-1')
    expect(fs.readFileSync(kept).equals(fs.readFileSync(file('anim.gif')))).toBe(true)
  })

  it('shrinks a big picture before it is decoded here, keeping its transparency', async () => {
    ffmpeg(['-f', 'lavfi', '-i', 'color=red:s=3000x1200,format=rgba', '-frames:v', '1', '-update', '1', file('big.png')])
    const out = fs.mkdtempSync(path.join(dir, 'big-'))

    await squarePreview(file('big.png'), path.join(out, 'square.jpg'))
    expect(readImageHeader(decoded.at(-1)!)).toMatchObject({ format: 'png', width: 512, height: 512 })
    // png color type 6 is RGBA
    expect(decoded.at(-1)![25]).toBe(6)

    ffmpeg(['-i', file('big.png'), file('big.bmp')])
    await pickedPreview(file('big.bmp'), out, 'preview-1')
    expect(readImageHeader(decoded.at(-1)!)).toMatchObject({ width: 2048, height: 819 })
    expect(fs.readdirSync(out).filter((name) => name.includes('shrunk'))).toEqual([])
  })
})
