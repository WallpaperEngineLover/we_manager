import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  dir: '',
  wallpapers: new Map<string, Record<string, unknown>>(),
  capture: vi.fn<(path: string, opts: unknown, out: string) => Promise<void>>(),
  animated: true
}))

vi.mock('./library.service', () => ({
  getWallpaper: (id: string) => m.wallpapers.get(id),
  updateWallpaper: (id: string, patch: Record<string, unknown>) => { m.wallpapers.set(id, { ...m.wallpapers.get(id), ...patch }) }
}))
vi.mock('./lwe-launch', () => ({ captureLweScreenshot: (...a: Parameters<typeof m.capture>) => m.capture(...a) }))
vi.mock('./wallpaper.service', () => ({ isAnimatedWallpaper: () => m.animated, lweOptionsFor: () => Promise.resolve({ fps: 5 }) }))
vi.mock('../utils/paths', () => ({ getThumbnailsPath: () => m.dir }))

const svc = await import('./thumbnail.service')

beforeEach(() => {
  m.dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'th-')), 'thumbs')
  m.wallpapers = new Map([['1', { id: '1', title: 'T', localPath: '/lib/1', type: 'scene' }]])
  m.animated = true
  m.capture.mockReset().mockImplementation(async (_p, _o, out) => { fs.writeFileSync(out, 'png') })
})

describe('generateThumbnail', () => {
  it('captures a screenshot and uses it as the preview', async () => {
    const result = await svc.generateThumbnail('1')
    expect(result.customPreview).toMatch(/1-\d+\.png$/)
    expect(path.dirname(result.customPreview!)).toBe(m.dir)
    expect(result.useOriginalPreview).toBe(false)
    expect(m.capture).toHaveBeenCalledWith('/lib/1', { fps: 5 }, result.customPreview)
  })

  it('replaces its own earlier thumbnail', async () => {
    const first = (await svc.generateThumbnail('1')).customPreview!
    await new Promise((r) => setTimeout(r, 3))
    const second = (await svc.generateThumbnail('1')).customPreview!
    expect(second).not.toBe(first)
    expect(fs.existsSync(first)).toBe(false)
    expect(fs.existsSync(second)).toBe(true)
  })

  it('refuses an unknown wallpaper, one that is not downloaded and one that cannot be captured', async () => {
    await expect(svc.generateThumbnail('x')).rejects.toThrow(/not found/)
    m.wallpapers.set('2', { id: '2' })
    await expect(svc.generateThumbnail('2')).rejects.toThrow(/not downloaded/)
    m.animated = false
    await expect(svc.generateThumbnail('1')).rejects.toThrow(/Only scene/)
  })
})

describe('useThumbnailFile', () => {
  it('copies a picked image next to the others', () => {
    const src = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pic-')), 'My Photo.JPG')
    fs.writeFileSync(src, 'jpg')
    const result = svc.useThumbnailFile('1', src)
    expect(result.customPreview).toMatch(/1-\d+\.jpg$/)
    expect(fs.readFileSync(result.customPreview!, 'utf8')).toBe('jpg')
    expect(fs.existsSync(src)).toBe(true)
  })

  it('does not take a file that is not an image', () => {
    expect(() => svc.useThumbnailFile('1', '/x/y.txt')).toThrow(/Pick a png/)
    expect(() => svc.useThumbnailFile('nope', '/x/y.png')).toThrow(/not found/)
  })
})

describe('deleteThumbnail', () => {
  it('removes its own file and goes back to the original preview', async () => {
    const own = (await svc.generateThumbnail('1')).customPreview!
    const result = svc.deleteThumbnail('1')
    expect(result.customPreview).toBeUndefined()
    expect(fs.existsSync(own)).toBe(false)
  })

  it('leaves a file that is not its own alone', () => {
    const foreign = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fo-')), 'mine.png')
    fs.writeFileSync(foreign, 'x')
    m.wallpapers.set('1', { ...m.wallpapers.get('1'), customPreview: foreign })
    svc.deleteThumbnail('1')
    expect(fs.existsSync(foreign)).toBe(true)
  })
})
