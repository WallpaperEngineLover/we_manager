import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const h = vi.hoisted(() => ({ data: { entries: {} } as Record<string, unknown>, failWrites: false }))
const probe = vi.hoisted(() => ({
  duration: vi.fn<(file: string) => Promise<number | undefined>>(),
  forget: vi.fn<(file: string) => void>(),
  codec: 'h264' as string | undefined
}))

vi.mock('./safeStore', () => ({
  openCacheStore: () => ({
    get: (key: string) => structuredClone(h.data[key]),
    set: (key: string, value: unknown) => {
      if (h.failWrites) throw new Error('ENOSPC: no space left on device')
      h.data[key] = structuredClone(value)
    }
  })
}))
vi.mock('./video', async () => {
  const actual = await vi.importActual<typeof import('./video')>('./video')
  return {
    ...actual,
    getVideoProbe: async (file: string) => {
      const duration = await probe.duration(file)
      return duration === undefined ? undefined : { duration, codec: probe.codec }
    },
    forgetVideoProbe: probe.forget
  }
})

const { cachedCodec, cachedDuration, revalidateDuration, fillMissingDurations, flushDurationCache, pruneDurations, retryUnreadableDurations } = await import('./videoDurationCache')

let dir = ''

function wallpaper(id: string, size = 10) {
  const folder = path.join(dir, id)
  fs.mkdirSync(folder, { recursive: true })
  fs.writeFileSync(path.join(folder, 'v.mp4'), Buffer.alloc(size))
  return { id, type: 'video' as const, localPath: folder, file: 'v.mp4' }
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wem-duration-'))
  probe.duration.mockReset()
  probe.forget.mockReset()
  probe.codec = 'h264'
  h.failWrites = false
})

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('video duration cache', () => {
  it('keeps the codec next to the length', async () => {
    probe.duration.mockResolvedValue(3)
    probe.codec = 'hevc'
    await revalidateDuration(wallpaper('codec1'))
    expect(cachedCodec('codec1')).toBe('hevc')
    probe.codec = undefined
    const second = wallpaper('codec2')
    await revalidateDuration(second)
    expect(cachedCodec('codec2')).toBeUndefined()
    expect(cachedDuration('codec2')).toBe(3)
    probe.duration.mockClear()
    await revalidateDuration(second)
    expect(probe.duration).not.toHaveBeenCalled()
  })

  it('probes an entry from before the codec was kept again', async () => {
    h.data.entries = { old: { file: path.join(dir, 'old', 'v.mp4'), mtimeMs: 0, size: 10, duration: 5 } }
    const w = wallpaper('old')
    expect(cachedCodec('old')).toBeUndefined()
    probe.duration.mockResolvedValue(5)
    probe.codec = 'h264'
    expect(await fillMissingDurations([w])).toBe(true)
    expect(cachedCodec('old')).toBe('h264')
  })

  it('probes once and reuses the length while the file is unchanged', async () => {
    probe.duration.mockResolvedValue(12.5)
    const w = wallpaper('a')
    expect(await revalidateDuration(w)).toBe(true)
    expect(cachedDuration('a')).toBe(12.5)
    expect(await revalidateDuration(w)).toBe(false)
    expect(probe.duration).toHaveBeenCalledTimes(1)
  })

  it('probes again only the wallpaper whose file changed', async () => {
    probe.duration.mockResolvedValue(5)
    const a = wallpaper('b1')
    const b = wallpaper('b2')
    await fillMissingDurations([a, b])
    expect(probe.duration).toHaveBeenCalledTimes(2)

    fs.writeFileSync(path.join(b.localPath, 'v.mp4'), Buffer.alloc(99))
    probe.duration.mockResolvedValue(7)
    expect(await revalidateDuration(a)).toBe(false)
    expect(await revalidateDuration(b)).toBe(true)
    expect(probe.duration).toHaveBeenCalledTimes(3)
    expect(cachedDuration('b1')).toBe(5)
    expect(cachedDuration('b2')).toBe(7)
  })

  it('tells after every length it learned, not only when the pass ends', async () => {
    probe.duration.mockResolvedValue(4)
    const learned = vi.fn<() => void>()
    await fillMissingDurations([wallpaper('d1'), wallpaper('d2'), wallpaper('d3')], learned)
    expect(learned).toHaveBeenCalledTimes(3)
  })

  it('leaves the rest alone once told to stop', async () => {
    probe.duration.mockResolvedValue(4)
    let stop = false
    await fillMissingDurations(
      ['e1', 'e2', 'e3', 'e4', 'e5', 'e6'].map((id) => wallpaper(id)),
      () => { stop = true },
      () => stop
    )
    expect(probe.duration.mock.calls.length).toBeLessThan(6)
  })

  it('fills only wallpapers without an entry and does not retry unreadable ones', async () => {
    probe.duration.mockResolvedValueOnce(3).mockResolvedValueOnce(undefined)
    const known = wallpaper('c1')
    const broken = wallpaper('c2')
    await revalidateDuration(known)
    probe.duration.mockClear()

    expect(await fillMissingDurations([known, broken])).toBe(false)
    expect(probe.duration).toHaveBeenCalledTimes(1)
    await fillMissingDurations([known, broken])
    expect(probe.duration).toHaveBeenCalledTimes(1)
    expect(cachedDuration('c2')).toBeUndefined()
  })

  it('drops the entry when the wallpaper is no longer a video file on disk', async () => {
    probe.duration.mockResolvedValue(9)
    const w = wallpaper('d')
    await revalidateDuration(w)
    fs.rmSync(w.localPath, { recursive: true })
    expect(await revalidateDuration(w)).toBe(true)
    expect(cachedDuration('d')).toBeUndefined()
  })

  it('writes the entries to the store on flush', async () => {
    probe.duration.mockResolvedValue(1)
    await revalidateDuration(wallpaper('e'))
    expect((h.data.entries as Record<string, unknown>).e).toBeUndefined()
    flushDurationCache()
    expect((h.data.entries as Record<string, unknown>).e).toBeDefined()
  })

  it('does not throw when the entries cannot be written', async () => {
    probe.duration.mockResolvedValue(1)
    await revalidateDuration(wallpaper('e2'))
    h.failWrites = true
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(() => flushDurationCache()).not.toThrow()
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })

  it('asks again about an unreadable video once its file has changed', async () => {
    probe.duration.mockResolvedValueOnce(undefined)
    const w = wallpaper('f')
    expect(await revalidateDuration(w)).toBe(false)
    expect(await revalidateDuration(w)).toBe(false)
    expect(probe.duration).toHaveBeenCalledTimes(1)

    fs.writeFileSync(path.join(w.localPath, 'v.mp4'), Buffer.alloc(500))
    probe.duration.mockResolvedValueOnce(42)
    expect(await revalidateDuration(w)).toBe(true)
    expect(cachedDuration('f')).toBe(42)
  })

  it('a pass probes an unreadable video again once its file has changed', async () => {
    probe.duration.mockResolvedValueOnce(undefined)
    const w = wallpaper('f2')
    await fillMissingDurations([w])
    expect(probe.duration).toHaveBeenCalledTimes(1)

    fs.writeFileSync(path.join(w.localPath, 'v.mp4'), Buffer.alloc(500))
    probe.duration.mockResolvedValueOnce(42)
    expect(await fillMissingDurations([w])).toBe(true)
    expect(cachedDuration('f2')).toBe(42)
  })

  it('tries an unreadable video again after a while or when told the tools changed', async () => {
    probe.duration.mockResolvedValue(undefined)
    const w = wallpaper('h')
    await fillMissingDurations([w])
    await fillMissingDurations([w])
    expect(probe.duration).toHaveBeenCalledTimes(1)

    retryUnreadableDurations()
    probe.duration.mockResolvedValue(8)
    await fillMissingDurations([w])
    expect(cachedDuration('h')).toBe(8)

    const later = wallpaper('i')
    probe.duration.mockClear()
    probe.duration.mockResolvedValue(undefined)
    await fillMissingDurations([later])
    const now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 11 * 60 * 1000)
    probe.duration.mockResolvedValue(4)
    await fillMissingDurations([later])
    clock.mockRestore()
    expect(cachedDuration('i')).toBe(4)
  })

  it('never runs more than four probes at once', async () => {
    let running = 0
    let peak = 0
    probe.duration.mockImplementation(async () => {
      running++
      peak = Math.max(peak, running)
      await new Promise((resolve) => setTimeout(resolve, 5))
      running--
      return 2
    })
    const all = Array.from({ length: 12 }, (_, n) => wallpaper(`g${n}`))
    await Promise.all(all.map((w) => revalidateDuration(w)))
    expect(probe.duration).toHaveBeenCalledTimes(12)
    expect(peak).toBe(4)
  })

  it('drops entries of wallpapers that are no longer in the library', async () => {
    probe.duration.mockResolvedValue(8)
    await revalidateDuration(wallpaper('h1'))
    await revalidateDuration(wallpaper('h2'))
    pruneDurations(new Set(['h1']))
    expect(cachedDuration('h1')).toBe(8)
    expect(cachedDuration('h2')).toBeUndefined()
  })

  it('only refreshes known entries when asked to, never creates one', async () => {
    probe.duration.mockResolvedValue(4)
    const w = wallpaper('i')
    expect(await revalidateDuration(w, true)).toBe(false)
    expect(probe.duration).not.toHaveBeenCalled()
    await revalidateDuration(w)
    probe.duration.mockClear()
    expect(await revalidateDuration(w, true)).toBe(false)
    expect(probe.duration).not.toHaveBeenCalled()
  })

  it('probes an unknown video that was asked about while a refresh of known ones was running', async () => {
    const w = wallpaper('shared')
    probe.duration.mockResolvedValue(4)
    const skipped = revalidateDuration(w, true)
    const wanted = revalidateDuration(w, false)
    expect(await skipped).toBe(false)
    expect(await wanted).toBe(true)
    expect(cachedDuration('shared')).toBe(4)
    expect(probe.duration).toHaveBeenCalledTimes(1)
  })

  it('leaves wallpapers that are still downloading to a later pass', async () => {
    probe.duration.mockResolvedValue(6)
    await fillMissingDurations([{ ...wallpaper('j'), downloading: true }])
    expect(probe.duration).not.toHaveBeenCalled()
  })

  it('does not probe a half-written video of a known entry', async () => {
    probe.duration.mockResolvedValue(5)
    const w = wallpaper('k')
    await revalidateDuration(w)
    fs.writeFileSync(path.join(w.localPath, 'v.mp4'), Buffer.alloc(20))
    probe.duration.mockClear()
    expect(await revalidateDuration({ ...w, downloading: true }, true)).toBe(false)
    expect(probe.duration).not.toHaveBeenCalled()
    expect(cachedDuration('k')).toBe(5)
  })
})
