import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  root: '',
  system: new Set<string>(),
  calls: [] as { file: string; args: string[] }[],
  listed: 'V....D libx265              libx265 H.265\nV....D hevc_nvenc          NVIDIA NVENC\n',
  failEncode: new Set<string>(),
  greenFor: new Set<string>(),
  noList: false
}))

vi.mock('electron', () => ({ app: { getPath: () => '/tmp' }, screen: { getAllDisplays: () => [] } }))
vi.mock('child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('child_process')>()),
  execFile: (file: string, args: string[], _opts: unknown, cb: (err: Error | null, stdout: string) => void) => {
    h.calls.push({ file, args })
    const joined = args.join(' ')
    const done = (err: Error | null, out = ''): void => { queueMicrotask(() => { cb(err, out) }) }
    if (args.includes('-encoders')) return done(h.noList ? new Error('no ffmpeg') : null, h.listed)
    const encoder = /probe-\d+-(\w+)\.mkv/.exec(joined)?.[1]
    if (args.includes('-y')) return done(encoder && h.failEncode.has(encoder) ? new Error('encode failed') : null)
    if (args.includes('signalstats,metadata=print:file=-') || joined.includes('signalstats')) {
      const green = encoder !== undefined && h.greenFor.has(encoder)
      const [y, u, v] = green ? [150, 40, 30] : [100, 128, 128]
      return done(null, `lavfi.signalstats.YAVG=${y}\nlavfi.signalstats.UAVG=${u}\nlavfi.signalstats.VAVG=${v}\n`)
    }
    return done(null, '')
  }
}))
vi.mock('./library.service', () => ({
  getAllWallpapers: () => [],
  getDirSizeAsync: async () => 0,
  getWallpaper: () => null,
  normalizeType: () => 'video',
  readProjectJson: () => null,
  refreshVideoProbe: () => {},
  updateWallpaper: () => {}
}))
vi.mock('../utils/fsync', async (original) => ({
  ...(await original<typeof import('../utils/fsync')>()),
  fsyncPath: () => Promise.resolve()
}))
vi.mock('./display.service', () => ({ getWallpapersInUse: () => new Set() }))
vi.mock('./config.service', () => ({ getConfiguredWorkshopPath: () => null, getVideoToolSettings: () => ({}) }))
vi.mock('../i18n', () => ({ t: (key: string) => key }))
vi.mock('../utils/paths', () => ({ getDataPath: () => path.join(h.root, 'data') }))
vi.mock('../utils/ffmpegDir', () => ({ getFfmpegDir: () => path.join(h.root, 'ffmpeg') }))
vi.mock('../utils/platform', () => ({
  isCommandAvailable: (name: string) => h.system.has(name),
  invalidateCommandCache: () => {}
}))
vi.mock('../utils/flatpak', () => ({
  hostCommand: (file: string, args: string[]) => [file, args],
  invalidateHostCommandCache: () => {},
  isFlatpak: () => false,
  isHostCommandAvailable: () => false
}))
vi.mock('../utils/videoDurationCache', () => ({ retryUnreadableDurations: async () => undefined }))

async function boot() {
  vi.resetModules()
  return await import('./video-tools.service')
}

beforeEach(() => {
  h.root = fs.mkdtempSync(path.join(os.tmpdir(), 'vt-status-'))
  h.system = new Set(['ffmpeg', 'ffprobe'])
  h.calls = []
  h.failEncode = new Set()
  h.greenFor = new Set()
  h.noList = false
})

afterEach(() => {
  fs.rmSync(h.root, { recursive: true, force: true })
})

describe('getVideoToolsStatus', () => {
  it('lists the encoders that write the right picture, best one first', async () => {
    const { getVideoToolsStatus } = await boot()
    const status = await getVideoToolsStatus()
    expect(status.encoders).toEqual([
      { encoder: 'hevc_nvenc', source: 'system', device: undefined },
      { encoder: 'libx265', source: 'system', device: undefined }
    ])
    expect(status.wrong).toEqual([])
    expect(status.downloaded).toBe(false)
    expect(status.canDownload).toBe(process.arch === 'x64' || process.arch === 'arm64')
  })

  it('tests each listed encoder with a generated picture and compares colours', async () => {
    const { getVideoToolsStatus } = await boot()
    await getVideoToolsStatus()
    const encodes = h.calls.filter((c) => c.args.includes('-y'))
    expect(encodes.map((c) => c.args.at(-1)!.replace(/^.*probe-\d+-/, ''))).toEqual(['hevc_nvenc.mkv', 'libx265.mkv'])
    expect(encodes[0].file).toBe('ffmpeg')
    expect(encodes[0].args).toEqual(expect.arrayContaining(['-f', 'lavfi', '-i', 'testsrc2=s=640x360:d=1:r=10']))
  })

  it('reports an encoder that writes a wrong picture and keeps it out of the list', async () => {
    h.greenFor.add('hevc_nvenc')
    const { getVideoToolsStatus } = await boot()
    const status = await getVideoToolsStatus()
    expect(status.encoders.map((e) => e.encoder)).toEqual(['libx265'])
    expect(status.wrong).toEqual([{ encoder: 'hevc_nvenc', source: 'system' }])
  })

  it('drops an encoder whose test run fails without calling it wrong', async () => {
    h.failEncode.add('hevc_nvenc')
    const { getVideoToolsStatus } = await boot()
    const status = await getVideoToolsStatus()
    expect(status.encoders.map((e) => e.encoder)).toEqual(['libx265'])
    expect(status.wrong).toEqual([])
  })

  it('has no encoders when ffmpeg cannot list them or is not there', async () => {
    h.noList = true
    let { getVideoToolsStatus } = await boot()
    expect((await getVideoToolsStatus()).encoders).toEqual([])
    h.system = new Set()
    h.calls = []
    ;({ getVideoToolsStatus } = await boot())
    const status = await getVideoToolsStatus()
    expect(status).toMatchObject({ encoders: [], wrong: [], downloaded: false })
    expect(h.calls).toEqual([])
  })

  it('asks ffmpeg once and reuses the answer', async () => {
    const { getVideoToolsStatus } = await boot()
    await getVideoToolsStatus()
    const first = h.calls.length
    await getVideoToolsStatus()
    expect(h.calls).toHaveLength(first)
  })

  it('uses a downloaded ffmpeg through its own binary', async () => {
    h.system = new Set()
    fs.mkdirSync(path.join(h.root, 'ffmpeg'), { recursive: true })
    fs.writeFileSync(path.join(h.root, 'ffmpeg', 'ffmpeg'), '')
    const { getVideoToolsStatus } = await boot()
    const status = await getVideoToolsStatus()
    expect(status.downloaded).toBe(true)
    expect(status.encoders.map((e) => [e.encoder, e.source])).toEqual([['hevc_nvenc', 'downloaded'], ['libx265', 'downloaded']])
    expect(h.calls[0].file).toBe(path.join(h.root, 'ffmpeg', 'ffmpeg'))
  })

  it('does not list one encoder twice when both sources have it', async () => {
    fs.mkdirSync(path.join(h.root, 'ffmpeg'), { recursive: true })
    fs.writeFileSync(path.join(h.root, 'ffmpeg', 'ffmpeg'), '')
    const { getVideoToolsStatus } = await boot()
    const status = await getVideoToolsStatus()
    expect(status.encoders.map((e) => [e.encoder, e.source])).toEqual([['hevc_nvenc', 'system'], ['libx265', 'system']])
  })

  it('forgets the downloaded answer when the download is removed', async () => {
    fs.mkdirSync(path.join(h.root, 'ffmpeg'), { recursive: true })
    fs.writeFileSync(path.join(h.root, 'ffmpeg', 'ffmpeg'), '')
    h.system = new Set()
    const { getVideoToolsStatus, removeDownloadedFfmpeg } = await boot()
    expect((await getVideoToolsStatus()).encoders).toHaveLength(2)
    await removeDownloadedFfmpeg()
    const after = await getVideoToolsStatus()
    expect(after).toMatchObject({ encoders: [], downloaded: false })
  })
})
