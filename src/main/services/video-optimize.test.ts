import { EventEmitter } from 'events'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  dir: '',
  file: '',
  info: { codec: 'h264', width: 1920, height: 1080, fps: 30, duration: 10, size: 1000, bitDepth: 8, hasAudio: true } as Record<string, unknown>,
  encoders: [{ encoder: 'libx265', source: 'system' }] as { encoder: string; source: string }[],
  inUse: new Set<string>(),
  backupOriginal: false,
  badEncoder: '' as string,
  colors: { want: { y: 100, u: 128, v: 128 } as unknown, got: { y: 100, u: 128, v: 128 } as unknown },
  exit: { code: 0, writeOutput: true, empty: false, stderr: '' },
  spawned: [] as { bin: string; args: string[] }[],
  freeBlocks: { bavail: 1_000_000, bsize: 4096 },
  sends: [] as { channel: string; payload: Record<string, unknown> }[]
}))

class FakeChild extends EventEmitter {
  stdout = new EventEmitter()
  stderr = new EventEmitter()
  killed: string | undefined
  kill(signal: string) { this.killed = signal }
}

vi.mock('child_process', () => ({
  spawn: (bin: string, args: string[]) => {
    m.spawned.push({ bin, args })
    const child = new FakeChild()
    setImmediate(() => {
      if (m.exit.writeOutput) fs.writeFileSync(args[args.length - 1], m.exit.empty ? '' : 'encoded')
      child.stdout.emit('data', Buffer.from('out_time_us=5000000\n'))
      if (m.exit.stderr) child.stderr.emit('data', Buffer.from(m.exit.stderr))
      child.emit('close', m.exit.code)
    })
    return child
  }
}))
vi.mock('../utils/fsync', () => ({ fsyncPath: () => Promise.resolve() }))
vi.mock('./display.service', () => ({ getWallpapersInUse: () => m.inUse }))
vi.mock('./config.service', () => ({ getVideoToolSettings: () => ({ backupOriginal: m.backupOriginal }) }))
vi.mock('../i18n', () => ({ t: (k: string) => k }))
vi.mock('./video-ffmpeg', () => ({
  frameColor: (_s: string, input: string[]) => {
    if (input[1] === m.file) return Promise.resolve(m.colors.want)
    const final = input[1].includes('.optimizing.')
    const wrong = final && m.spawned.length > 0 && m.spawned.at(-1)!.args.includes(m.badEncoder)
    return Promise.resolve(wrong ? m.colors.got : m.colors.want)
  },
  hasSource: () => true,
  renderDevices: () => ['/dev/dri/renderD128'],
  run: () => Promise.resolve(''),
  scratchDir: () => Promise.resolve(os.tmpdir()),
  command: (source: string, bin: string, args: string[]) => [bin, args]
}))
vi.mock('./video-encoders', () => ({
  PICTURE_FAILURES_TO_BAN: 2,
  badEncoders: new Set<string>(),
  badKey: (source: string, encoder: string) => `${source}:${encoder}`,
  getVideoToolsStatus: () => Promise.resolve({ encoders: m.encoders }),
  pictureFailures: new Map<string, number>()
}))
vi.mock('./video-probe', () => ({
  probeFile: () => Promise.resolve(m.info),
  requireVideo: () => ({ dir: m.dir, file: m.file })
}))

const realFs = await import('fs')
const statfs = vi.spyOn(realFs.promises, 'statfs').mockImplementation(() => Promise.resolve(m.freeBlocks as never))

const opt = await import('./video-optimize')
const encoders = await import('./video-encoders')
const { state, OptimizeError } = await import('./video-job-state')

const win = {
  isDestroyed: () => false,
  webContents: { send: (channel: string, payload: Record<string, unknown>) => m.sends.push({ channel, payload }) }
} as never

beforeEach(() => {
  vi.clearAllMocks()
  statfs.mockImplementation(() => Promise.resolve(m.freeBlocks as never))
  m.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vo-'))
  m.file = path.join(m.dir, 'clip.mp4')
  fs.writeFileSync(m.file, 'x'.repeat(100))
  m.info = { codec: 'h264', width: 1920, height: 1080, fps: 30, duration: 10, size: 1000, bitDepth: 8, hasAudio: true }
  m.encoders = [{ encoder: 'libx265', source: 'system' }]
  m.inUse.clear()
  m.backupOriginal = false
  m.badEncoder = ''
  m.colors = { want: { y: 100, u: 128, v: 128 }, got: { y: 250, u: 0, v: 0 } }
  m.exit = { code: 0, writeOutput: true, empty: false, stderr: '' }
  m.spawned = []
  m.freeBlocks = { bavail: 1_000_000, bsize: 4096 }
  m.sends = []
  state.job = null
  state.staged = null
  state.quickRunning = false
  state.quickCancelled = false
  ;(encoders.badEncoders as Set<string>).clear()
  ;(encoders.pictureFailures as Map<string, number>).clear()
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

describe('validateOptions', () => {
  const info = { codec: 'h264', width: 1920, height: 1080, fps: 30, duration: 10, size: 1, bitDepth: 8, hasAudio: true } as never
  const hevc = { ...(info as object), codec: 'hevc' } as never

  it('accepts a plain conversion', () => {
    expect(() => opt.validateOptions(info, { encoder: 'auto', crf: 26 } as never)).not.toThrow()
  })

  it('skips a scale that would not shrink the video', () => {
    expect(() => opt.validateOptions(info, { scale: { width: 3840, height: 2160, mode: 'fit' } } as never)).toThrow('optimize.errScale')
  })

  it('skips a frame rate that is not lower', () => {
    expect(() => opt.validateOptions(info, { fps: 60 } as never)).toThrow('optimize.errFps')
  })

  it('checks the cut ranges', () => {
    expect(() => opt.validateOptions(info, { cut: { start: 50, end: 60 } } as never)).toThrow('optimize.errCut')
    expect(() => opt.validateOptions(info, { cut: { start: 0, end: 5, more: [{ start: 4, end: 6 }] } } as never)).toThrow('optimize.errCutOrder')
    expect(() => opt.validateOptions(info, { cut: { start: 0, end: 5, more: [{ start: 6, end: 8 }], copy: true } } as never)).toThrow('optimize.errCut')
  })

  it('needs audio to remove and something to do', () => {
    expect(() => opt.validateOptions({ ...(info as object), hasAudio: false } as never, { removeAudio: true } as never)).toThrow('optimize.errNoAudio')
    expect(() => opt.validateOptions(info, { copyVideo: true } as never)).toThrow('optimize.errNothing')
    expect(() => opt.validateOptions(hevc, {} as never)).toThrow('optimize.errNothing')
    expect(() => opt.validateOptions(hevc, { force: true } as never)).not.toThrow()
  })
})

describe('startOptimize', () => {
  it('encodes, stages the result and reports progress', async () => {
    const result = await opt.startOptimize('1', { encoder: 'auto', crf: 26 } as never, win)
    expect(result).toMatchObject({ originalSize: 1000, newSize: 7, encoder: 'libx265' })
    expect(state.staged).toMatchObject({ id: '1', original: m.file, final: m.file, cutApplied: false })
    expect(state.job).toBeNull()
    expect(m.sends.map((s) => s.payload.stage)).toContain('done')
    expect(m.sends.some((s) => s.payload.stage === 'encoding' && s.payload.percentage === 50)).toBe(true)
  })

  it('picks a free name next to a file of the same name', async () => {
    fs.writeFileSync(path.join(m.dir, 'clip.mkv'), 'other')
    m.file = path.join(m.dir, 'clip.webm')
    fs.writeFileSync(m.file, 'x')
    await opt.startOptimize('1', { encoder: 'auto', crf: 26 } as never, win)
    expect(state.staged!.final).toBe(path.join(m.dir, 'clip (2).mkv'))
  })

  it('copies the streams when only the audio goes', async () => {
    m.info.codec = 'hevc'
    const result = await opt.startOptimize('1', { encoder: 'auto', crf: 26, removeAudio: true } as never, win)
    expect(result.encoder).toBeUndefined()
    expect(m.spawned[0].args).toContain('copy')
  })

  it('refuses while something else runs, and for a video on a screen', async () => {
    state.staged = { id: 'other' } as never
    await expect(opt.startOptimize('1', { encoder: 'auto' } as never, win)).rejects.toMatchObject({ kind: 'busy' })
    state.staged = null
    m.inUse.add('1')
    await expect(opt.startOptimize('1', { encoder: 'auto' } as never, win)).rejects.toMatchObject({ kind: 'skip' })
    expect(state.job).toBeNull()
  })

  it('needs an encoder and free disk space', async () => {
    m.encoders = []
    await expect(opt.startOptimize('1', { encoder: 'auto' } as never, win)).rejects.toThrow('optimize.errNoEncoder')
    m.encoders = [{ encoder: 'libx265', source: 'system' }]
    m.freeBlocks = { bavail: 1, bsize: 1 }
    await expect(opt.startOptimize('1', { encoder: 'auto' } as never, win)).rejects.toThrow('optimize.errSpace')
    m.backupOriginal = true
    m.freeBlocks = { bavail: 1150, bsize: 1 }
    await expect(opt.startOptimize('1', { encoder: 'auto' } as never, win)).rejects.toThrow('optimize.errSpace')
  })

  it('fails cleanly when ffmpeg fails, and removes the temp file', async () => {
    m.exit = { code: 1, writeOutput: false, empty: false, stderr: 'line1\nline2\nline3\nline4' }
    await expect(opt.startOptimize('1', { encoder: 'auto' } as never, win)).rejects.toThrow('optimize.errFailed')
    expect(fs.readdirSync(m.dir)).toEqual(['clip.mp4'])
    expect(m.sends.at(-1)!.payload.stage).toBe('error')
  })

  it('fails when ffmpeg wrote an empty file', async () => {
    m.exit.empty = true
    await expect(opt.startOptimize('1', { encoder: 'auto' } as never, win)).rejects.toThrow('optimize.errFailed')
    expect(fs.readdirSync(m.dir)).toEqual(['clip.mp4'])
  })

  it('does not stage anything when the job was cancelled', async () => {
    const run = opt.startOptimize('1', { encoder: 'auto' } as never, win)
    await new Promise((r) => setImmediate(r))
    opt.cancelOptimize()
    await expect(run).rejects.toBeInstanceOf(OptimizeError)
    expect(state.staged).toBeNull()
  })

  it('stops a quick run that was cancelled before the job began', async () => {
    state.quickRunning = true
    state.quickCancelled = true
    await expect(opt.startOptimize('1', { encoder: 'auto' } as never, win)).rejects.toMatchObject({ kind: 'cancelled' })
  })
})

describe('the picture check', () => {
  it('rejects a result whose picture is wrong and tries the next encoder', async () => {
    m.encoders = [{ encoder: 'hevc_nvenc', source: 'system' }, { encoder: 'libx265', source: 'system' }]
    m.badEncoder = 'hevc_nvenc'
    const result = await opt.startOptimize('1', { encoder: 'auto', crf: 26 } as never, win)
    expect(result.skipped).toContain('hevc_nvenc')
    expect(result.encoder).toBe('libx265')
    expect(fs.readdirSync(m.dir).filter((n) => n.includes('rejected'))).toEqual([])
  })

  it('keeps the rejected file next to the video when the encoder was chosen by hand', async () => {
    m.badEncoder = 'libx265'
    await expect(opt.startOptimize('1', { encoder: 'libx265', crf: 26 } as never, win)).rejects.toThrow('optimize.errPicture')
    expect(fs.readdirSync(m.dir).some((n) => n.includes('(libx265 rejected)'))).toBe(true)
    expect(state.staged).toBeNull()
  })

  it('bans an encoder after repeated wrong pictures', async () => {
    m.badEncoder = 'libx265'
    for (let i = 0; i < 2; i++) await opt.startOptimize('1', { encoder: 'libx265', crf: 26 } as never, win).catch(() => undefined)
    expect((encoders.badEncoders as Set<string>).has('system:libx265')).toBe(true)
  })
})

describe('cancelOptimize', () => {
  it('flags the quick run and kills the encoder', () => {
    const child = { kill: vi.fn<(s: string) => void>() }
    const helper = { kill: vi.fn<(s: string) => void>() }
    state.quickRunning = true
    const job = { id: '1', child, helpers: new Set([helper]), cancelled: false }
    state.job = job as never
    opt.cancelOptimize()
    expect(state.quickCancelled).toBe(true)
    expect(job.cancelled).toBe(true)
    expect(child.kill).toHaveBeenCalledWith('SIGTERM')
    expect(helper.kill).toHaveBeenCalledWith('SIGTERM')
    state.job = null
  })

  it('does nothing without a job', () => {
    expect(() => opt.cancelOptimize()).not.toThrow()
  })
})
