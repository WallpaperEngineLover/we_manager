import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

type Callback = (error: Error | null, result?: { stdout: string }) => void

const execFile = vi.fn<(cmd: string, args: string[], opts: unknown, done: Callback) => void>()
const isCommandAvailable = vi.fn<(cmd: string) => boolean>()

vi.mock('child_process', () => ({ execFile }))
vi.mock('./platform', () => ({ isCommandAvailable }))

const { findWallpaperVideoFile, findWallpaperVideoFileAsync, getVideoFps, getVideoDurationSec, getVideoProbe, setFfprobe } = await import('./video')

function probeReturns(stdout: string): void {
  execFile.mockImplementation((_cmd: string, _args: string[], _opts: unknown, done: Callback) => { done(null, { stdout }) })
}

let dir = ''

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wem-video-'))
  execFile.mockReset()
  isCommandAvailable.mockReset()
  isCommandAvailable.mockReturnValue(true)
})

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('findWallpaperVideoFile', () => {
  it('uses the file project.json names when it exists', () => {
    fs.writeFileSync(path.join(dir, 'a.mp4'), '')
    fs.writeFileSync(path.join(dir, 'b.mp4'), '')
    expect(findWallpaperVideoFile(dir, 'b.mp4')).toBe(path.join(dir, 'b.mp4'))
  })

  it('falls back to the first video by extension, any case', () => {
    fs.writeFileSync(path.join(dir, 'notes.txt'), '')
    fs.writeFileSync(path.join(dir, 'clip.MKV'), '')
    expect(findWallpaperVideoFile(dir, 'missing.mp4')).toBe(path.join(dir, 'clip.MKV'))
  })

  it('is undefined without a video or for a missing folder', () => {
    fs.writeFileSync(path.join(dir, 'preview.gif'), '')
    expect(findWallpaperVideoFile(dir)).toBeUndefined()
    expect(findWallpaperVideoFile(path.join(dir, 'nope'))).toBeUndefined()
  })
})

describe('a file name that leaves the wallpaper folder', () => {
  it('is not used, the folder\'s own video is', async () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'wem-video-out-'))
    try {
      fs.writeFileSync(path.join(outside, 'secret.mp4'), '')
      const folder = path.join(dir, 'item')
      fs.mkdirSync(folder)
      fs.writeFileSync(path.join(folder, 'own.webm'), '')
      const escape = path.relative(folder, path.join(outside, 'secret.mp4'))
      expect(findWallpaperVideoFile(folder, escape)).toBe(path.join(folder, 'own.webm'))
      expect(await findWallpaperVideoFileAsync(folder, escape)).toBe(path.join(folder, 'own.webm'))
      expect(await findWallpaperVideoFileAsync(folder, path.join(outside, 'secret.mp4'))).toBe(path.join(folder, 'own.webm'))
    } finally {
      fs.rmSync(outside, { recursive: true, force: true })
    }
  })

  it('async lookup follows the same rules as the sync one', async () => {
    fs.writeFileSync(path.join(dir, 'a.mp4'), '')
    fs.writeFileSync(path.join(dir, 'b.mp4'), '')
    expect(await findWallpaperVideoFileAsync(dir, 'b.mp4')).toBe(path.join(dir, 'b.mp4'))
    expect(await findWallpaperVideoFileAsync(dir, 'missing.mp4')).toBe(path.join(dir, 'a.mp4'))
    expect(await findWallpaperVideoFileAsync(path.join(dir, 'nope'))).toBeUndefined()
  })
})

describe('getVideoFps', () => {
  it('rounds the frame rate and prefers r_frame_rate', () => {
    probeReturns('30000/1001,25/1\n')
    return expect(getVideoFps('/v/ntsc.mp4')).resolves.toBe(30)
  })

  it('uses avg_frame_rate when the first one is unusable', async () => {
    probeReturns('0/0,60/1\n')
    expect(await getVideoFps('/v/avg.mp4')).toBe(60)
  })

  it('asks ffprobe for the first video stream of that file', async () => {
    probeReturns('25/1,25/1\n')
    await getVideoFps('/v/args.mp4')
    expect(execFile).toHaveBeenCalledWith(
      'ffprobe',
      ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=r_frame_rate,avg_frame_rate', '-of', 'csv=p=0', '/v/args.mp4'],
      { timeout: 10_000, encoding: 'utf8' },
      expect.any(Function)
    )
  })

  it('does not round a rate to zero or keep a negative one', async () => {
    probeReturns('0/1,-5/1\n')
    expect(await getVideoFps('/v/zero.mp4')).toBeUndefined()
  })

  it('caches per file', async () => {
    probeReturns('24/1,24/1\n')
    await getVideoFps('/v/cached.mp4')
    await getVideoFps('/v/cached.mp4')
    expect(execFile).toHaveBeenCalledTimes(1)
  })

  it('is undefined without ffprobe, and on a probe error', async () => {
    isCommandAvailable.mockReturnValue(false)
    expect(await getVideoFps('/v/noprobe.mp4')).toBeUndefined()
    expect(execFile).not.toHaveBeenCalled()

    isCommandAvailable.mockReturnValue(true)
    execFile.mockImplementation((_c: string, _a: string[], _o: unknown, done: Callback) => { done(new Error('boom')) })
    expect(await getVideoFps('/v/broken.mp4')).toBeUndefined()
    probeReturns('30/1,30/1\n')
    expect(await getVideoFps('/v/broken.mp4')).toBe(30)
  })
})

describe('with the ffprobe of the app', () => {
  afterEach(() => setFfprobe(undefined))

  const print = (duration: number, codec = 'hevc') => JSON.stringify({ streams: [{ codec_name: codec }], format: { duration: String(duration) } })

  it('measures through it, also when no ffprobe is on the PATH', async () => {
    isCommandAvailable.mockReturnValue(false)
    const run = vi.fn<(args: string[]) => Promise<string>>(async (args) => (args.includes('json') ? print(7.5) : '50/1,50/1'))
    setFfprobe(run)
    expect(await getVideoDurationSec('/v/ext.mp4')).toBe(7.5)
    expect((await getVideoProbe('/v/ext.mp4'))?.codec).toBe('hevc')
    expect(run).toHaveBeenCalledTimes(1)
    expect(await getVideoFps('/v/ext.mp4')).toBe(50)
    expect(execFile).not.toHaveBeenCalled()
  })

  it('measures a file again after it was replaced', async () => {
    const file = path.join(dir, 'a.mp4')
    fs.writeFileSync(file, 'long video')
    setFfprobe(async () => print(fs.statSync(file).size))
    expect(await getVideoDurationSec(file)).toBe(10)
    fs.writeFileSync(file, 'cut')
    expect(await getVideoDurationSec(file)).toBe(3)
  })

  it('does not remember that ffprobe was missing or failed', async () => {
    setFfprobe(vi.fn<() => Promise<string | undefined>>().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce(print(4)))
    expect(await getVideoDurationSec('/v/extfail.mp4')).toBeUndefined()
    expect(await getVideoDurationSec('/v/extfail.mp4')).toBeUndefined()
    expect(await getVideoDurationSec('/v/extfail.mp4')).toBe(4)
  })
})

describe('getVideoDurationSec', () => {
  it('parses the duration', async () => {
    probeReturns('{"streams":[{"codec_name":"h264"}],"format":{"duration":"12.5"}}')
    expect(await getVideoDurationSec('/v/dur.mp4')).toBe(12.5)
  })

  it('reports the codec of the first video stream', async () => {
    probeReturns('{"streams":[{"codec_name":"hevc"}],"format":{"duration":"3"}}')
    expect(await getVideoProbe('/v/codec.mp4')).toEqual({ duration: 3, codec: 'hevc' })
  })

  it('asks ffprobe for the container duration', async () => {
    probeReturns('{"format":{"duration":"3"}}')
    await getVideoDurationSec('/v/dargs.mp4')
    expect(execFile).toHaveBeenCalledWith(
      'ffprobe',
      ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name:format=duration', '-of', 'json', '/v/dargs.mp4'],
      { timeout: 10_000, encoding: 'utf8' },
      expect.any(Function)
    )
  })

  it('caches per file and skips ffprobe when it is missing', async () => {
    probeReturns('{"format":{"duration":"8"}}')
    await getVideoDurationSec('/v/dcache.mp4')
    await getVideoDurationSec('/v/dcache.mp4')
    expect(execFile).toHaveBeenCalledTimes(1)

    isCommandAvailable.mockReturnValue(false)
    expect(await getVideoDurationSec('/v/dnone.mp4')).toBeUndefined()
  })

  it('is undefined when the probe fails', async () => {
    execFile.mockImplementation((_c: string, _a: string[], _o: unknown, done: Callback) => { done(new Error('boom')) })
    expect(await getVideoDurationSec('/v/dfail.mp4')).toBeUndefined()
  })

  it('rejects zero and garbage', async () => {
    probeReturns('{"format":{"duration":"N/A"}}')
    expect(await getVideoDurationSec('/v/na.mp4')).toBeUndefined()
    probeReturns('{"format":{"duration":"0"}}')
    expect(await getVideoDurationSec('/v/zero.mp4')).toBeUndefined()
  })
})
