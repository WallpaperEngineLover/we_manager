import * as fs from 'fs'
import * as path from 'path'
import { nativeImage } from 'electron'
import { PREVIEW_LIMIT } from '@shared/workshop-publish'
import { readImageHeader, type ImageHeader } from '../utils/imageHeader'
import { readGrowingHead } from '../utils/pkg'
import { ffprobeSource, run } from './video-ffmpeg'
import { t } from '../i18n'

const SQUARE_SIZE = 512
const PICKED_MAX_SIDE = 2048
const SQUARE_FILTER = `crop='min(iw,ih)':'min(iw,ih)',scale='min(${SQUARE_SIZE},iw)':-1`
const PICKED_FILTER = `scale='min(${PICKED_MAX_SIDE},iw)':'min(${PICKED_MAX_SIDE},ih)':force_original_aspect_ratio=decrease`
const FFMPEG_TIMEOUT_MS = 60_000

// by EXIF orientation, the texture loader and nativeImage ignore the tag
const UPRIGHT_FILTERS: Record<number, string> = {
  2: 'hflip',
  3: 'hflip,vflip',
  4: 'vflip',
  5: 'transpose=0',
  6: 'transpose=1',
  7: 'transpose=3',
  8: 'transpose=2'
}

async function ffmpegStill(input: string, out: string, before: string[] = [], filter?: string): Promise<void> {
  const source = ffprobeSource()
  if (!source) throw new Error(t('optimize.errNoFfmpeg'))
  await run(
    source,
    'ffmpeg',
    ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y', ...before, '-i', input, ...(filter ? ['-vf', filter] : []), '-frames:v', '1', '-update', '1', '-q:v', '2', out],
    FFMPEG_TIMEOUT_MS
  )
}

export interface UprightImage {
  file: string
  header: ImageHeader
}

// a png's header is in the first bytes, a jpeg's frame comes after its EXIF block; other formats have none to find
async function headerOf(file: string): Promise<ImageHeader | null> {
  const handle = await fs.promises.open(file, 'r')
  try {
    const { size } = await handle.stat()
    const start = Buffer.alloc(2)
    await handle.read(start, 0, 2, 0)
    const jpeg = start[0] === 0xff && start[1] === 0xd8
    return await readGrowingHead(handle, size, readImageHeader, jpeg ? Infinity : 0)
  } finally {
    await handle.close()
  }
}

export async function uprightImage(file: string, dir: string, name = 'upright', also?: string): Promise<UprightImage> {
  const header = await headerOf(file)
  if (header && header.orientation === 1) return { file, header }
  const out = path.join(dir, `${name}.${header ? 'jpg' : 'png'}`)
  const filters = [header && UPRIGHT_FILTERS[header.orientation], also].filter(Boolean).join(',')
  await ffmpegStill(file, out, header ? ['-noautorotate'] : [], filters || undefined)
  const converted = await headerOf(out)
  if (!converted) throw new Error(t('create.errUnreadable'))
  return { file: out, header: { ...converted, orientation: 1 } }
}

export async function videoFrame(video: string, seconds: number, out: string): Promise<void> {
  await ffmpegStill(video, out, seconds > 0 ? ['-ss', seconds.toFixed(3)] : [], SQUARE_FILTER)
}

// from the bytes: createFromPath reads a scale factor out of names like "x@2x.png"
async function loadImage(file: string): Promise<Electron.NativeImage> {
  const image = nativeImage.createFromBuffer(await fs.promises.readFile(file))
  if (image.isEmpty()) throw new Error(t('create.errUnreadable'))
  return image
}

// nativeImage works on the main thread, a camera picture would freeze the app, so ffmpeg shrinks it first when it is there
async function loadShrunk(file: string, maxSide: number, filter: string, temp: string): Promise<Electron.NativeImage> {
  const header = await headerOf(file)
  if (!header || Math.max(header.width, header.height) <= maxSide || !ffprobeSource()) return loadImage(file)
  try {
    await ffmpegStill(file, temp, [], filter)
    return await loadImage(temp)
  } catch (err) {
    console.warn(`[NewWallpaper] ffmpeg could not shrink ${file}:`, err)
    return loadImage(file)
  } finally {
    await fs.promises.rm(temp, { force: true })
  }
}

function bounded(image: Electron.NativeImage): Electron.NativeImage {
  const { width, height } = image.getSize()
  if (Math.max(width, height) <= PICKED_MAX_SIDE) return image
  return image.resize({ ...(width >= height ? { width: PICKED_MAX_SIDE } : { height: PICKED_MAX_SIDE }), quality: 'best' })
}

function jpegUnderLimit(image: Electron.NativeImage): Buffer {
  let current = bounded(image)
  for (;;) {
    for (const quality of [90, 75, 60]) {
      const data = current.toJPEG(quality)
      if (data.length <= PREVIEW_LIMIT) return data
    }
    const { width } = current.getSize()
    if (width <= 64) throw new Error(t('publish.problem.preview-large'))
    current = current.resize({ width: Math.round(width * 0.75), quality: 'best' })
  }
}

/** the centre square of a png or jpeg, as Wallpaper Engine's previews are shaped */
export async function squarePreview(file: string, out: string): Promise<void> {
  const image = await loadShrunk(file, SQUARE_SIZE, SQUARE_FILTER, `${out}.shrunk.png`)
  const { width, height } = image.getSize()
  const side = Math.min(width, height)
  const square = image.crop({ x: Math.floor((width - side) / 2), y: Math.floor((height - side) / 2), width: side, height: side })
  const sized = side > SQUARE_SIZE ? square.resize({ width: SQUARE_SIZE, height: SQUARE_SIZE, quality: 'best' }) : square
  await fs.promises.writeFile(out, jpegUnderLimit(sized))
}

/**
 * A picture the user picked: kept byte for byte when Steam takes it as it is (an animated gif stays animated), else
 * converted. Returns the file written in `dir` under `name`.
 */
export async function pickedPreview(file: string, dir: string, name: string): Promise<string> {
  const extension = path.extname(file).toLowerCase()
  const { size } = await fs.promises.stat(file)
  if (extension === '.gif') {
    if (size > PREVIEW_LIMIT) throw new Error(t('publish.problem.preview-large'))
    const out = path.join(dir, `${name}.gif`)
    await fs.promises.copyFile(file, out)
    return out
  }
  // not under the default name, that is the wallpaper's own picture when it had to be converted
  const { file: upright, header } = await uprightImage(file, dir, `${name}-upright`, PICKED_FILTER)
  if (size <= PREVIEW_LIMIT && upright === file) {
    const out = path.join(dir, `${name}.${header.format === 'png' ? 'png' : 'jpg'}`)
    await fs.promises.copyFile(file, out)
    return out
  }
  const jpeg = path.join(dir, `${name}.jpg`)
  await fs.promises.writeFile(jpeg, jpegUnderLimit(await loadShrunk(upright, PICKED_MAX_SIDE, PICKED_FILTER, path.join(dir, `${name}-shrunk.png`))))
  return jpeg
}
