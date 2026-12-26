import { IpcChannels } from '@shared/ipc-channels'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  send: vi.fn<(channel: string) => void>(),
  data: { wallpapers: {} as Record<string, Record<string, unknown>>, resolutionsVersion: 0 } as Record<string, unknown>,
  steam: true,
  details: new Map<string, { tags: string[] }>(),
  detailsFail: false,
  features: vi.fn<(w: unknown) => Promise<Record<string, unknown>>>()
}))

vi.mock('./library-store', () => ({
  store: { get: (k: string) => m.data[k], set: (k: string, v: unknown) => { m.data[k] = v } },
  sameTags: (a: string[] | undefined, b: string[]) => JSON.stringify(a ?? null) === JSON.stringify(b)
}))
vi.mock('../utils/notifyWindow', () => ({ sendToRenderer: m.send }))
vi.mock('./steam.service', () => ({ isSteamRunning: () => m.steam }))
vi.mock('./workshop.service', () => ({
  getWorkshopDetails: async () => { if (m.detailsFail) throw new Error('offline'); return m.details }
}))
vi.mock('../utils/hdr', () => ({ detectFeatures: (w: unknown) => m.features(w) }))
vi.mock('@shared/resolutions', () => ({ resolutionsFromTags: (tags: string[]) => tags.filter((t) => /^\d+p$/.test(t)) }))

let svc: typeof import('./library-backfill')

beforeEach(async () => {
  vi.clearAllMocks()
  vi.resetModules()
  svc = await import('./library-backfill')
  m.data = { wallpapers: {}, resolutionsVersion: 0 }
  m.steam = true
  m.details = new Map()
  m.detailsFail = false
  m.features.mockResolvedValue({ hdr: false, hrtf: false })
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
})

const wp = (id: string, extra: Record<string, unknown> = {}) => ({ id, source: 'workshop', ...extra })

describe('backfillResolutions', () => {
  it('does nothing while Steam is not running', async () => {
    m.steam = false
    await expect(svc.backfillResolutions()).resolves.toBe(false)
  })

  it('takes the resolutions from the live tags', async () => {
    m.data.wallpapers = { '1': wp('1'), '2': wp('2', { source: 'backup' }), '3': wp('3', { source: 'local' }), '4': wp('4', { resolutions: ['720p'] }) }
    m.data.resolutionsVersion = 2
    m.details = new Map([['1', { tags: ['1080p', 'Scene'] }]])
    await expect(svc.backfillResolutions()).resolves.toBe(true)
    const wallpapers = m.data.wallpapers as Record<string, { resolutions?: string[] }>
    expect(wallpapers['1'].resolutions).toEqual(['1080p'])
    expect(wallpapers['2'].resolutions).toBeUndefined()
    expect(wallpapers['4'].resolutions).toEqual(['720p'])
  })

  it('marks an item that is gone as having none, once', async () => {
    m.data.wallpapers = { '1': wp('1') }
    m.data.resolutionsVersion = 2
    await expect(svc.backfillResolutions()).resolves.toBe(true)
    expect((m.data.wallpapers as Record<string, { resolutions?: string[] }>)['1'].resolutions).toEqual([])
    await expect(svc.backfillResolutions()).resolves.toBe(false)
  })

  it('derives all again when the rules changed', async () => {
    m.data.wallpapers = { '1': wp('1', { resolutions: ['old'] }) }
    m.details = new Map([['1', { tags: ['4k', '1440p'] }]])
    await svc.backfillResolutions()
    expect((m.data.wallpapers as Record<string, { resolutions?: string[] }>)['1'].resolutions).toEqual(['1440p'])
    expect(m.data.resolutionsVersion).toBe(2)
  })

  it('gives up quietly when the workshop cannot be reached', async () => {
    m.data.wallpapers = { '1': wp('1') }
    m.detailsFail = true
    await expect(svc.backfillResolutions()).resolves.toBe(false)
  })
})

describe('the HDR pass', () => {
  const flush = () => new Promise((r) => setTimeout(r, 10))

  it('stores what was detected and tells the listener', async () => {
    m.data.wallpapers = { '1': wp('1', { localPath: '/a' }), '2': wp('2', { localPath: '/b', hdr: true, hrtf: false }), '3': wp('3'), '4': wp('4', { localPath: '/d', downloading: true }) }
    m.features.mockResolvedValue({ hdr: true, hrtf: false })
    svc.queueHdrCheck()
    await flush()
    expect(m.features).toHaveBeenCalledTimes(1)
    expect((m.data.wallpapers as Record<string, { hdr?: boolean }>)['1'].hdr).toBe(true)
    expect(m.send).toHaveBeenCalledWith(IpcChannels.EVENT_LIBRARY_CHANGED)
  })

  it('keeps an undecided item out of later passes this session', async () => {
    m.data.wallpapers = { '1': wp('1', { localPath: '/a' }) }
    m.features.mockResolvedValue({ hdr: undefined, hrtf: undefined })
    svc.queueHdrCheck()
    await flush()
    svc.queueHdrCheck()
    await flush()
    expect(m.features).toHaveBeenCalledTimes(1)
    svc.recheckHdr()
    await flush()
    expect(m.features).toHaveBeenCalledTimes(2)
  })

  it('treats a failing detection as undecided', async () => {
    m.data.wallpapers = { '1': wp('1', { localPath: '/a' }) }
    m.features.mockRejectedValue(new Error('no ffprobe'))
    svc.queueHdrCheck()
    await flush()
    svc.queueHdrCheck()
    await flush()
    expect(m.features).toHaveBeenCalledTimes(1)
  })

  it('runs again after a pass that was asked for while one was running', async () => {
    m.data.wallpapers = { '1': wp('1', { localPath: '/a' }) }
    let release!: () => void
    m.features.mockImplementationOnce(() => new Promise((r) => { release = () => r({ hdr: true, hrtf: true }) }))
    svc.queueHdrCheck()
    await new Promise((r) => setTimeout(r, 0))
    m.data.wallpapers = { ...(m.data.wallpapers as object), '2': wp('2', { localPath: '/b' }) }
    svc.queueHdrCheck()
    release()
    await flush()
    expect(m.features).toHaveBeenCalledTimes(2)
  })
})
