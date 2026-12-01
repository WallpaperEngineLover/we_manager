import { describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const store = new Map<string, string>()
  const g = globalThis as Record<string, unknown>
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) }
  Object.defineProperty(globalThis, 'navigator', { value: { languages: ['en'] }, configurable: true })
  g.document = { documentElement: {} }
})

const { formatFileSize } = await import('./format')
const { getPreviewSrc } = await import('./preview')
const { toggle } = await import('./array')
const { forEachIgnoringErrors } = await import('./async')
const { screenLabel } = await import('./screens')
const { openWorkshopPage, openProfilePage, isWorkshopId } = await import('./steam')
const { copyIdList } = await import('./clipboard')
const { buildOptimizeOptions } = await import('./optimizeOptions')

describe('formatFileSize', () => {
  it('uses the unit that fits', () => {
    expect(formatFileSize(undefined)).toBeNull()
    expect(formatFileSize(0)).toBeNull()
    expect(formatFileSize(2048)).toBe('2 KB')
    expect(formatFileSize(5 * 1024 * 1024)).toBe('5 MB')
    expect(formatFileSize(1.5 * 1024 * 1024 * 1024)).toBe('1.5 GB')
  })
})

describe('getPreviewSrc', () => {
  it('prefers the custom preview unless the original is requested', () => {
    expect(getPreviewSrc(undefined)).toBeUndefined()
    expect(getPreviewSrc({ customPreview: '/c.png', previewLocal: '/l.png' })).toBe('wallpaper:///c.png')
    expect(getPreviewSrc({ customPreview: '/c.png', previewLocal: '/l.png', useOriginalPreview: true })).toBe('wallpaper:///l.png')
    expect(getPreviewSrc({ previewUrl: 'https://x/p.png' })).toBe('https://x/p.png')
  })
})

describe('array and async helpers', () => {
  it('toggles a value in a list', () => {
    expect(toggle([1, 2], 3)).toEqual([1, 2, 3])
    expect(toggle([1, 2], 2)).toEqual([1])
  })

  it('runs every item even when some fail', async () => {
    const seen: number[] = []
    await forEachIgnoringErrors([1, 2, 3], async (n) => {
      seen.push(n)
      if (n === 2) throw new Error('x')
    })
    expect(seen).toEqual([1, 2, 3])
  })

  it('labels the all-screens target', () => {
    expect(screenLabel('DP-1')).toBe('DP-1')
    expect(screenLabel('*')).not.toBe('*')
  })
})

describe('steam links', () => {
  it('opens pages through the shell', () => {
    const openExternal = vi.fn<(url: string) => Promise<void>>(() => Promise.resolve())
    ;(globalThis as Record<string, unknown>).window = { electronAPI: { shell: { openExternal } } }
    openWorkshopPage('123')
    openProfilePage('765')
    expect(openExternal).toHaveBeenNthCalledWith(1, 'steam://url/CommunityFilePage/123')
    expect(openExternal).toHaveBeenNthCalledWith(2, 'steam://url/SteamIDPage/765')
    expect(isWorkshopId('123')).toBe(true)
    expect(isWorkshopId('12a')).toBe(false)
  })
})

describe('copyIdList', () => {
  it('writes one id per line and says so', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve())
    Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText }, languages: ['en'] }, configurable: true })
    const toast = vi.fn<(message: string) => void>()
    await copyIdList(['1', '2'], toast)
    expect(writeText).toHaveBeenCalledWith('1\n2')
    expect(toast).toHaveBeenCalledOnce()
  })

  it('reports a clipboard failure', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.reject(new Error('denied')))
    Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText }, languages: ['en'] }, configurable: true })
    const toast = vi.fn<(message: string) => void>()
    await copyIdList(['1'], toast)
    expect(toast.mock.calls[0][0]).toContain('denied')
  })
})

describe('buildOptimizeOptions', () => {
  const base = {
    encoder: 'auto' as const, crf: 26, force: true, hevc: false, scaleOn: false, box: null, mode: 'fit' as const,
    fpsActive: false, fpsValue: 30, dropAudio: false, reencode: true, cutOn: false, cutValid: false,
    cutParts: [], fastCut: false, fastCutAllowed: false
  }

  it('only forces re-encoding of video that is already HEVC', () => {
    expect(buildOptimizeOptions(base, 100).force).toBe(false)
    expect(buildOptimizeOptions({ ...base, hevc: true }, 100).force).toBe(true)
  })

  it('adds scale and fps only when they are active', () => {
    const o = buildOptimizeOptions({ ...base, scaleOn: true, box: { width: 1920, height: 1080 }, fpsActive: true }, 100)
    expect(o.scale).toEqual({ width: 1920, height: 1080, mode: 'fit' })
    expect(o.fps).toBe(30)
    expect(buildOptimizeOptions({ ...base, scaleOn: true, box: null }, 100).scale).toBeUndefined()
  })

  it('copies the video stream when only the audio is dropped', () => {
    const o = buildOptimizeOptions({ ...base, dropAudio: true, reencode: false }, 100)
    expect(o).toMatchObject({ removeAudio: true, copyVideo: true })
    expect(buildOptimizeOptions({ ...base, dropAudio: true, reencode: true }, 100).copyVideo).toBeUndefined()
  })

  it('clips the cut ranges to the duration and keeps extra parts', () => {
    const cutParts = [{ start: '0:00', end: '0:10' }, { start: '0:20', end: '5:00' }]
    const o = buildOptimizeOptions({ ...base, cutOn: true, cutValid: true, cutParts, fastCut: true, fastCutAllowed: true }, 60)
    expect(o.cut).toEqual({ start: 0, end: 10, copy: true, more: [{ start: 20, end: 60 }] })
  })
})
