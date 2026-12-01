import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  dir: '',
  release: null as unknown,
  pattern: null as RegExp | null,
  busy: false,
  exec: vi.fn<(file: string, args: string[], opts: unknown) => Promise<unknown>>(),
  download: vi.fn<(asset: unknown, dest: string, cb: (f: number) => void) => Promise<void>>(),
  cache: new Map<string, unknown>([['downloaded', 1]]),
  retry: vi.fn<() => void>(),
  sent: [] as Record<string, unknown>[]
}))

vi.mock('../utils/ffmpegDir', () => ({ getFfmpegDir: () => m.dir }))
vi.mock('../utils/github', () => ({
  downloadVerified: (...a: Parameters<typeof m.download>) => m.download(...a),
  fetchLatestRelease: () => Promise.resolve(m.release)
}))
vi.mock('../utils/videoDurationCache', () => ({ retryUnreadableDurations: m.retry }))
vi.mock('../i18n', () => ({ t: (k: string) => k }))
vi.mock('./video-ffmpeg', () => ({ assetPattern: () => m.pattern }))
vi.mock('./video-encoders', () => ({ encoderCache: m.cache }))
vi.mock('../utils/exec', () => ({ execFileAsync: (...a: Parameters<typeof m.exec>) => m.exec(...a) }))
vi.mock('./video-job-state', async () => {
  const actual = await vi.importActual<typeof import('./video-job-state')>('./video-job-state')
  return { ...actual, downloadedFfmpegBusy: () => m.busy }
})

const svc = await import('./video-ffmpeg-download')
const { state } = await import('./video-job-state')

const win = { isDestroyed: () => false, webContents: { send: (_c: string, p: Record<string, unknown>) => m.sent.push(p) } } as never

beforeEach(() => {
  vi.clearAllMocks()
  m.dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ff-')), 'ffmpeg')
  m.pattern = /^ffmpeg-n(\d+)\.(\d+)-linux64-gpl\.tar\.xz$/
  m.release = { assets: [{ name: 'ffmpeg-n6.1-linux64-gpl.tar.xz', size: 4_194_304 }, { name: 'ffmpeg-n7.0-linux64-gpl.tar.xz', size: 8_388_608 }, { name: 'other.zip', size: 1 }] }
  m.busy = false
  m.sent = []
  m.cache.set('downloaded', 1)
  m.exec.mockImplementation(async (file, args) => {
    if (file === 'tar') {
      const staging = args[args.indexOf('-C') + 1]
      fs.writeFileSync(path.join(staging, 'ffmpeg'), 'bin')
      fs.writeFileSync(path.join(staging, 'ffprobe'), 'bin')
    }
    return { stdout: '' }
  })
  m.download.mockImplementation(async (_a, _d, cb) => { cb(0.5) })
  state.downloading = false
  state.removing = false
})

describe('downloadFfmpeg', () => {
  it('downloads the newest build and installs it', async () => {
    await svc.downloadFfmpeg(win)
    expect(m.download.mock.calls[0][0]).toMatchObject({ name: 'ffmpeg-n7.0-linux64-gpl.tar.xz' })
    expect(fs.existsSync(path.join(m.dir, 'ffmpeg'))).toBe(true)
    expect(m.cache.has('downloaded')).toBe(false)
    expect(m.retry).toHaveBeenCalled()
    expect(m.sent.at(-1)).toMatchObject({ itemId: 'ffmpeg', stage: 'done' })
    expect(m.sent.some((s) => s.stage === 'downloading' && s.percentage === 45)).toBe(true)
    expect(state.downloading).toBe(false)
    expect(fs.existsSync(`${m.dir}.download.tar.xz`)).toBe(false)
  })

  it('replaces an older install', async () => {
    fs.mkdirSync(m.dir, { recursive: true })
    fs.writeFileSync(path.join(m.dir, 'old'), '1')
    await svc.downloadFfmpeg(win)
    expect(fs.existsSync(path.join(m.dir, 'old'))).toBe(false)
  })

  it('refuses while a job or another download runs', async () => {
    m.busy = true
    await expect(svc.downloadFfmpeg(win)).rejects.toMatchObject({ kind: 'busy' })
  })

  it('fails when no build matches this system', async () => {
    m.pattern = null
    await expect(svc.downloadFfmpeg(win)).rejects.toThrow('optimize.errNoBuild')
    expect(m.sent.at(-1)).toMatchObject({ stage: 'error' })
    m.pattern = /x/
    m.release = null
    await expect(svc.downloadFfmpeg(win)).rejects.toThrow('optimize.errNoBuild')
    expect(state.downloading).toBe(false)
  })

  it('cleans up when the download breaks', async () => {
    m.download.mockRejectedValue(new Error('checksum'))
    await expect(svc.downloadFfmpeg(win)).rejects.toThrow('checksum')
    expect(fs.existsSync(`${m.dir}.staging`)).toBe(false)
    expect(m.cache.has('downloaded')).toBe(true)
  })
})

describe('removeDownloadedFfmpeg', () => {
  it('removes the folder and forgets the encoders', async () => {
    fs.mkdirSync(m.dir, { recursive: true })
    await svc.removeDownloadedFfmpeg()
    expect(fs.existsSync(m.dir)).toBe(false)
    expect(m.cache.has('downloaded')).toBe(false)
    expect(state.removing).toBe(false)
  })

  it('refuses while busy', async () => {
    m.busy = true
    await expect(svc.removeDownloadedFfmpeg()).rejects.toMatchObject({ kind: 'busy' })
  })
})
