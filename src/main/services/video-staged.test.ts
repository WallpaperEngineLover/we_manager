import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  wallpapers: [] as unknown[],
  inUse: new Set<string>(),
  backupOriginal: false,
  updateWallpaper: vi.fn<(id: string, patch: unknown) => void>(),
  refreshVideoProbe: vi.fn<(id: string) => void>(),
  forgetVideoProbe: vi.fn<(file: string) => void>(),
  cancelOptimize: vi.fn<() => void>()
}))

vi.mock('./library.service', () => ({
  getAllWallpapers: () => m.wallpapers,
  getDirSizeAsync: () => Promise.resolve(1234),
  refreshVideoProbe: m.refreshVideoProbe,
  updateWallpaper: m.updateWallpaper
}))
vi.mock('../utils/fsync', async (original) => ({
  ...(await original<typeof import('../utils/fsync')>()),
  fsyncPath: () => Promise.resolve()
}))
vi.mock('./display.service', () => ({ getWallpapersInUse: () => m.inUse }))
vi.mock('./config.service', () => ({ getVideoToolSettings: () => ({ backupOriginal: m.backupOriginal }) }))
vi.mock('../utils/video', () => ({ forgetVideoProbe: m.forgetVideoProbe }))
vi.mock('../i18n', () => ({ t: (k: string) => k }))
vi.mock('./video-optimize', () => ({ cancelOptimize: m.cancelOptimize }))

const staged = await import('./video-staged')
const { state, OptimizeError } = await import('./video-job-state')

let root: string
let original: string
let temp: string

function stage(extra: Record<string, unknown> = {}) {
  state.staged = { id: '1', root, temp, original, final: original, info: {} as never, cutApplied: false, ...extra } as never
}

beforeEach(() => {
  vi.clearAllMocks()
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-'))
  original = path.join(root, 'video.mp4')
  temp = path.join(root, '.video.mp4.optimizing.abc')
  fs.writeFileSync(original, 'old video')
  fs.writeFileSync(temp, 'new')
  fs.writeFileSync(path.join(root, 'project.json'), JSON.stringify({ file: 'video.mp4', title: 'T' }))
  m.inUse.clear()
  m.backupOriginal = false
  m.wallpapers = []
  state.job = null
  state.staged = null
  state.finishing = false
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

describe('finishOptimize', () => {
  it('replaces the video with the staged result and updates the library', async () => {
    stage()
    await staged.finishOptimize('1', true)
    expect(fs.readFileSync(original, 'utf8')).toBe('new')
    expect(fs.existsSync(temp)).toBe(false)
    expect(state.staged).toBeNull()
    expect(m.updateWallpaper).toHaveBeenCalledWith('1', { file: 'video.mp4', fileSize: 1234 })
    expect(m.refreshVideoProbe).toHaveBeenCalledWith('1')
    expect(m.forgetVideoProbe).toHaveBeenCalledWith(original)
  })

  it('keeps a copy of the original when that is on', async () => {
    m.backupOriginal = true
    stage()
    await staged.finishOptimize('1', true)
    expect(fs.readFileSync(path.join(root, 'video (original).mp4'), 'utf8')).toBe('old video')
    m.backupOriginal = true
    fs.writeFileSync(temp, 'newer')
    stage()
    await staged.finishOptimize('1', true)
    expect(fs.existsSync(path.join(root, 'video (original 2).mp4'))).toBe(true)
  })

  it('points the project at a renamed result and drops the old file', async () => {
    const final = path.join(root, 'video-hevc.mp4')
    stage({ final })
    await staged.finishOptimize('1', true)
    expect(fs.existsSync(original)).toBe(false)
    expect(fs.readFileSync(final, 'utf8')).toBe('new')
    expect(JSON.parse(fs.readFileSync(path.join(root, 'project.json'), 'utf8'))).toEqual({ file: 'video-hevc.mp4', title: 'T' })
    expect(m.updateWallpaper).toHaveBeenCalledWith('1', expect.objectContaining({ file: 'video-hevc.mp4' }))
  })

  it('reads a project.json that starts with a byte order mark', async () => {
    fs.writeFileSync(path.join(root, 'project.json'), '\uFEFF' + JSON.stringify({ file: 'video.mp4', title: 'T' }))
    stage({ final: path.join(root, 'video-hevc.mp4') })
    await staged.finishOptimize('1', true)
    expect(JSON.parse(fs.readFileSync(path.join(root, 'project.json'), 'utf8'))).toEqual({ file: 'video-hevc.mp4', title: 'T' })
  })

  it('keeps the tags edited while the original was copied', async () => {
    m.backupOriginal = true
    const final = path.join(root, 'video-hevc.mp4')
    stage({ final })
    const copyFile = fs.promises.copyFile.bind(fs.promises)
    const copying = vi.spyOn(fs.promises, 'copyFile').mockImplementation(async (...args) => {
      await copyFile(...args)
      fs.writeFileSync(path.join(root, 'project.json'), JSON.stringify({ file: 'video.mp4', title: 'T', tags: ['Anime'] }))
    })
    await staged.finishOptimize('1', true)
    copying.mockRestore()
    expect(JSON.parse(fs.readFileSync(path.join(root, 'project.json'), 'utf8'))).toEqual({ file: 'video-hevc.mp4', title: 'T', tags: ['Anime'] })
  })

  it('clears the trim when the cut was applied', async () => {
    stage({ cutApplied: true })
    await staged.finishOptimize('1', true)
    expect(m.updateWallpaper).toHaveBeenCalledWith('1', expect.objectContaining({ videoSegments: undefined, videoStart: undefined, videoEnd: undefined }))
  })

  it('discards the result when not kept', async () => {
    stage()
    await staged.finishOptimize('1', false)
    expect(fs.existsSync(temp)).toBe(false)
    expect(fs.readFileSync(original, 'utf8')).toBe('old video')
    expect(state.staged).toBeNull()
  })

  it('is fine with discarding what is gone, not with keeping it', async () => {
    await expect(staged.finishOptimize('1', false)).resolves.toBeUndefined()
    await expect(staged.finishOptimize('1', true)).rejects.toThrow('optimize.errNoResult')
    stage({ id: 'other' })
    await expect(staged.finishOptimize('1', true)).rejects.toThrow('optimize.errNoResult')
  })

  it('does not replace a video that is on a screen', async () => {
    stage()
    m.inUse.add('1')
    await expect(staged.finishOptimize('1', true)).rejects.toThrow('optimize.errInUse')
    expect(fs.readFileSync(original, 'utf8')).toBe('old video')
    expect(state.staged).not.toBeNull()
  })

  it('refuses a second keep while one is finishing, and ignores a second discard', async () => {
    state.finishing = true
    await expect(staged.finishOptimize('1', true)).rejects.toBeInstanceOf(OptimizeError)
    await expect(staged.finishOptimize('1', false)).resolves.toBeUndefined()
  })

  it('leaves the video alone and the copy removed when the swap fails', async () => {
    m.backupOriginal = true
    stage({ temp: path.join(root, 'missing.tmp') })
    await expect(staged.finishOptimize('1', true)).rejects.toThrow(/ENOENT/)
    expect(fs.readFileSync(original, 'utf8')).toBe('old video')
    expect(fs.existsSync(path.join(root, 'video (original).mp4'))).toBe(false)
    expect(state.finishing).toBe(false)
    expect(state.staged).toBeNull()
  })
})

describe('hasStagedResult and abandon', () => {
  it('reports the staged id', () => {
    expect(staged.hasStagedResult()).toBeNull()
    stage()
    expect(staged.hasStagedResult()).toBe('1')
  })

  it('cancels and discards a staged result when the page goes away', () => {
    stage()
    staged.abandonOptimize()
    expect(m.cancelOptimize).toHaveBeenCalled()
    expect(fs.existsSync(temp)).toBe(false)
    expect(state.staged).toBeNull()
  })

  it('keeps the staged result while it is being finished', () => {
    stage()
    state.finishing = true
    staged.abandonOptimize()
    expect(state.staged).not.toBeNull()
  })

  it('kills a running encode and removes its files on exit', () => {
    const child = { kill: vi.fn<(s: string) => void>() }
    const helper = { kill: vi.fn<(s: string) => void>() }
    const job = { id: '1', child, helpers: new Set([helper]), temp, cancelled: false }
    state.job = job as never
    stage({ temp: path.join(root, 'other.tmp') })
    fs.writeFileSync(path.join(root, 'other.tmp'), 'x')
    staged.discardStagedOnExit()
    expect(job.cancelled).toBe(true)
    expect(child.kill).toHaveBeenCalledWith('SIGKILL')
    expect(helper.kill).toHaveBeenCalledWith('SIGKILL')
    expect(fs.existsSync(temp)).toBe(false)
    expect(fs.existsSync(path.join(root, 'other.tmp'))).toBe(false)
    expect(state.staged).toBeNull()
  })
})

describe('sweepOptimizeLeftovers', () => {
  it('removes encode leftovers next to local videos but not next to workshop ones or the running job', async () => {
    const other = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-'))
    const leftover = path.join(other, '.clip.mp4.optimizing.zzz')
    fs.writeFileSync(leftover, 'x')
    const daysAgo = Date.now() / 1000 - 2 * 24 * 60 * 60
    fs.utimesSync(leftover, daysAgo, daysAgo)
    const ofTheEditor = path.join(other, '.clip.optimizing.mp4')
    fs.writeFileSync(ofTheEditor, 'x')
    fs.writeFileSync(path.join(other, 'clip.mp4'), 'v')
    const workshop = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-'))
    const workshopLeft = path.join(workshop, '.c.mp4.optimizing.q')
    fs.writeFileSync(workshopLeft, 'x')
    m.wallpapers = [
      { source: 'local', type: 'video', localPath: other, file: 'clip.mp4' },
      { source: 'workshop', type: 'video', localPath: workshop, file: 'c.mp4' },
      { source: 'local', type: 'scene', localPath: other, file: 'x' },
      { source: 'local', type: 'video', localPath: root, file: 'video.mp4' }
    ]
    state.job = { id: '1', helpers: new Set(), temp, cancelled: false }
    await staged.sweepOptimizeLeftovers()
    expect(fs.existsSync(leftover)).toBe(false)
    expect(fs.existsSync(ofTheEditor)).toBe(true)
    expect(fs.existsSync(path.join(other, 'clip.mp4'))).toBe(true)
    expect(fs.existsSync(workshopLeft)).toBe(true)
    expect(fs.existsSync(temp)).toBe(true)
  })
})
