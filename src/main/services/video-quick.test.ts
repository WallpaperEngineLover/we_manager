import { beforeEach, describe, expect, it, vi } from 'vitest'

class FakeOptimizeError extends Error {
  constructor(public kind: string, message: string) { super(message) }
}

const m = vi.hoisted(() => ({
  settings: { trimMode: 'never', encoder: 'auto', backupOriginal: true } as Record<string, unknown>,
  encoders: [] as { encoder: string }[],
  inUse: new Set<string>(),
  busy: { value: false },
  folderBusy: { value: false },
  state: { quickRunning: false, quickCancelled: false },
  plan: { options: { crf: 26 } } as unknown,
  planned: [] as Record<string, unknown>[],
  requireVideo: vi.fn<(id: string) => unknown>(),
  probeFile: vi.fn<(file: string) => Promise<unknown>>(),
  startOptimize: vi.fn<(id: string, options: unknown, win: unknown) => Promise<{ newSize: number; originalSize: number }>>(),
  finishOptimize: vi.fn<(id: string, keep: boolean) => Promise<void>>(() => Promise.resolve()),
  staged: { value: undefined as string | undefined }
}))

vi.mock('./library.service', () => ({ getWallpaper: (id: string) => ({ title: `T${id}` }) }))
vi.mock('./display.service', () => ({ getWallpapersInUse: () => m.inUse }))
vi.mock('./config.service', () => ({ getVideoToolSettings: () => m.settings }))
vi.mock('../i18n', () => ({ t: (k: string, p?: Record<string, unknown>) => (p ? `${k} ${JSON.stringify(p)}` : k) }))
vi.mock('./video-encoders', () => ({ getVideoToolsStatus: () => Promise.resolve({ encoders: m.encoders }) }))
vi.mock('@shared/videoTrim', () => ({ trimAsCut: () => null }))
vi.mock('@shared/video-tools', () => ({
  planQuickOptimize: (_info: unknown, settings: Record<string, unknown>) => { m.planned.push(settings); return m.plan }
}))
vi.mock('./video-job-state', () => ({
  OptimizeError: FakeOptimizeError,
  ffmpegFolderBusy: () => m.folderBusy.value,
  optimizeBusy: () => m.busy.value,
  state: m.state
}))
vi.mock('./video-probe', () => ({ probeFile: m.probeFile, requireVideo: m.requireVideo }))
vi.mock('./video-optimize', () => ({ startOptimize: m.startOptimize }))
vi.mock('./video-staged', () => ({ finishOptimize: m.finishOptimize, hasStagedResult: () => m.staged.value }))

const { quickOptimize } = await import('./video-quick')

const send = vi.fn<(channel: string, payload: unknown) => void>()
const win = { isDestroyed: () => false, webContents: { send } } as never

beforeEach(() => {
  vi.clearAllMocks()
  m.settings = { trimMode: 'never', encoder: 'auto', backupOriginal: true }
  m.encoders = []
  m.inUse.clear()
  m.busy.value = false
  m.folderBusy.value = false
  m.state.quickRunning = false
  m.state.quickCancelled = false
  m.plan = { options: { crf: 26 } }
  m.planned = []
  m.staged.value = undefined
  m.requireVideo.mockReturnValue({ file: '/v.mp4', wallpaper: {} })
  m.probeFile.mockResolvedValue({ duration: 10 })
  m.startOptimize.mockResolvedValue({ originalSize: 100, newSize: 40 })
})

describe('quickOptimize', () => {
  it('replaces the video and reports the saved bytes', async () => {
    const report = await quickOptimize(['1', '2'], win)
    expect(report).toMatchObject({ optimized: 2, savedBytes: 120, originalsKept: true })
    expect(m.finishOptimize).toHaveBeenCalledWith('1', true)
    expect(send).toHaveBeenCalledWith(expect.any(String), { done: 0, total: 2, id: '1', title: 'T1' })
    expect(m.state.quickRunning).toBe(false)
  })

  it('refuses to start while another run is going', async () => {
    m.state.quickRunning = true
    await expect(quickOptimize(['1'], win)).rejects.toThrow('optimize.errBusy')
    m.state.quickRunning = false
    m.folderBusy.value = true
    await expect(quickOptimize(['1'], win)).rejects.toThrow('optimize.errBusy')
  })

  it('does not keep a result that is not smaller', async () => {
    m.startOptimize.mockResolvedValue({ originalSize: 100, newSize: 100 })
    const report = await quickOptimize(['1'], win)
    expect(m.finishOptimize).toHaveBeenCalledWith('1', false)
    expect(report.optimized).toBe(0)
    expect(report.lines[0]).toMatchObject({ kind: 'skipped', text: expect.stringContaining('quick.reasonBigger') })
  })

  it('skips a video that the plan leaves alone', async () => {
    m.plan = { skip: 'hevc' }
    const report = await quickOptimize(['1'], win)
    expect(report.lines[0].text).toContain('quick.reasonHevc')
    m.plan = { skip: 'size', size: '4K' }
    const second = await quickOptimize(['1'], win)
    expect(second.lines[0].text).toContain('quick.reasonHevcSize')
    expect(m.startOptimize).not.toHaveBeenCalled()
  })

  it('skips a wallpaper that is on a screen, and one while another job runs', async () => {
    m.inUse.add('1')
    const report = await quickOptimize(['1'], win)
    expect(report.lines[0].text).toContain('optimize.errInUse')
    m.busy.value = true
    const busy = await quickOptimize(['2'], win)
    expect(busy.lines[0].text).toContain('quick.reasonBusy')
  })

  it('lists a failure and goes on with the next video', async () => {
    m.startOptimize.mockRejectedValueOnce(new Error('ffmpeg died')).mockResolvedValueOnce({ originalSize: 10, newSize: 5 })
    const report = await quickOptimize(['1', '2'], win)
    expect(report.lines[0]).toMatchObject({ kind: 'failed' })
    expect(report.optimized).toBe(1)
  })

  it('discards a staged result after a failure', async () => {
    m.startOptimize.mockRejectedValue(new Error('x'))
    m.staged.value = '1'
    await quickOptimize(['1'], win)
    expect(m.finishOptimize).toHaveBeenCalledWith('1', false)
  })

  it('treats busy and skip errors as skips', async () => {
    m.requireVideo.mockImplementationOnce(() => { throw new FakeOptimizeError('busy', 'b') })
    m.requireVideo.mockImplementationOnce(() => { throw new FakeOptimizeError('skip', 'not a video') })
    const report = await quickOptimize(['1', '2'], win)
    expect(report.lines.map((l) => l.kind)).toEqual(['skipped', 'skipped'])
    expect(report.lines[1].text).toContain('not a video')
  })

  it('stops the whole run when it was cancelled', async () => {
    m.startOptimize.mockImplementation(() => {
      m.state.quickCancelled = true
      return Promise.reject(new FakeOptimizeError('cancelled', 'c'))
    })
    const report = await quickOptimize(['1', '2'], win)
    expect(m.startOptimize).toHaveBeenCalledTimes(1)
    expect(report.lines).toEqual([])
  })

  it('falls back to automatic when the chosen encoder is gone', async () => {
    m.settings = { ...m.settings, encoder: 'hevc_nvenc' }
    await quickOptimize(['1'], win)
    expect(m.planned[0].encoder).toBe('auto')
    m.encoders = [{ encoder: 'hevc_nvenc' }]
    await quickOptimize(['1'], win)
    expect(m.planned[1].encoder).toBe('hevc_nvenc')
  })
})
