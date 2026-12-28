import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  ffprobe: 'system' as string | null,
  out: '{}',
  runFails: false,
  wallpaper: null as Record<string, unknown> | null,
  project: null as Record<string, unknown> | null,
  workshop: null as string | null,
  updates: [] as [string, unknown][],
  displays: [] as { size: { width: number; height: number }; scaleFactor: number; label: string; id: number }[]
}))

vi.mock('electron', () => ({ screen: { getAllDisplays: () => m.displays } }))
vi.mock('./library.service', () => ({
  getWallpaper: () => m.wallpaper,
  normalizeType: (t: string) => t,
  readProjectJson: () => m.project,
  updateWallpaper: (id: string, patch: unknown) => m.updates.push([id, patch])
}))
vi.mock('./config.service', () => ({ getConfiguredWorkshopPath: () => m.workshop }))
vi.mock('../i18n', () => ({ t: (k: string) => k }))
vi.mock('./video-ffmpeg', () => ({
  ffprobeSource: () => m.ffprobe,
  run: () => (m.runFails ? Promise.reject(new Error('probe failed')) : Promise.resolve(m.out))
}))

const probe = await import('./video-probe')

const streams = (extra: Record<string, unknown> = {}) => JSON.stringify({
  streams: [{ codec_type: 'video', codec_name: 'h264', width: 1920, height: 1080, avg_frame_rate: '30000/1001', pix_fmt: 'yuv420p' }, { codec_type: 'audio' }],
  format: { duration: '12.5', size: '1000' }, ...extra
})

beforeEach(() => {
  m.ffprobe = 'system'
  m.runFails = false
  m.wallpaper = null
  m.project = null
  m.workshop = null
  m.updates = []
  m.displays = []
})

describe('probeFile', () => {
  it('reads the video stream, the audio and the container', async () => {
    m.out = streams()
    const info = await probe.probeFile('/v.mp4')
    expect(info).toMatchObject({ codec: 'h264', width: 1920, height: 1080, duration: 12.5, size: 1000, bitDepth: 8, hasAudio: true })
    expect(info.fps).toBeCloseTo(29.97, 2)
  })

  it('falls back to the nominal frame rate, 10 bit and the file size', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-'))
    const file = path.join(dir, 'v.mkv')
    fs.writeFileSync(file, 'abcd')
    m.out = JSON.stringify({ streams: [{ codec_type: 'video', width: 10, height: 10, avg_frame_rate: '0/0', r_frame_rate: '25/1', pix_fmt: 'yuv420p10le' }], format: {} })
    const info = await probe.probeFile(file)
    expect(info).toMatchObject({ fps: 25, bitDepth: 10, size: 4, duration: 0, hasAudio: false, codec: '' })
  })

  it('turns the size of a video stored on its side, and knows no frame rate for a bare time base', async () => {
    const size = async (rotation: number) => {
      m.out = JSON.stringify({ streams: [{ codec_type: 'video', width: 1920, height: 1080, avg_frame_rate: '1000/1', r_frame_rate: '1000/1', side_data_list: [{ rotation }] }], format: { size: '1' } })
      const info = await probe.probeFile('/v.mp4')
      expect(info.fps).toBe(0)
      return [info.width, info.height]
    }
    expect(await size(-90)).toEqual([1080, 1920])
    expect(await size(270)).toEqual([1080, 1920])
    expect(await size(180)).toEqual([1920, 1080])
  })

  it('needs ffprobe, and a video stream in the file', async () => {
    m.ffprobe = null
    await expect(probe.probeFile('/v')).rejects.toThrow('optimize.errNoFfmpeg')
    m.ffprobe = 'system'
    m.out = JSON.stringify({ streams: [{ codec_type: 'audio' }] })
    await expect(probe.probeFile('/v')).rejects.toMatchObject({ kind: 'skip' })
  })

  it('passes a failing probe on', async () => {
    m.runFails = true
    await expect(probe.probeFile('/v')).rejects.toThrow('probe failed')
  })
})

describe('isSteamManagedPath', () => {
  it('knows Steam workshop folders by their path and the configured workshop folder', () => {
    expect(probe.isSteamManagedPath('/home/me/.steam/steamapps/workshop/content/431960/1')).toBe(true)
    expect(probe.isSteamManagedPath('/home/me/.steam/SteamApps/Workshop/content/1')).toBe(true)
    expect(probe.isSteamManagedPath('/home/me/videos/a')).toBe(false)
    m.workshop = '/data/ws'
    expect(probe.isSteamManagedPath('/data/ws/1')).toBe(true)
    expect(probe.isSteamManagedPath('/data/other/1')).toBe(false)
  })
})

describe('requireVideo', () => {
  const local = (extra: Record<string, unknown> = {}) => ({ id: '1', title: 'T', source: 'local', type: 'video', file: 'a.mp4', localPath: '/home/me/videos/a', ...extra })

  it('finds the video file of a local wallpaper', () => {
    m.wallpaper = local()
    const found = probe.requireVideo('1')
    expect(found.file).toBe('/home/me/videos/a/a.mp4')
    expect(found.dir).toBe('/home/me/videos/a')
    expect(m.updates).toEqual([])
  })

  it('trusts project.json over the library entry and fixes the entry', () => {
    m.wallpaper = local({ file: 'old.mp4' })
    m.project = { type: 'video', file: 'new.mp4' }
    expect(probe.requireVideo('1').file).toBe('/home/me/videos/a/new.mp4')
    expect(m.updates).toEqual([['1', { type: 'video', file: 'new.mp4' }]])
  })

  it.each([
    ['an unknown wallpaper', null],
    ['one without files', local({ localPath: undefined })],
    ['a scene', local({ type: 'scene' })],
    ['one without a file name', local({ file: undefined })],
    ['a workshop item', local({ source: 'workshop' })],
    ['a folder Steam manages', local({ localPath: '/x/steamapps/workshop/content/1' })],
    ['a file outside its folder', local({ file: '../../etc/passwd' })]
  ])('refuses %s', (_name, wallpaper) => {
    m.wallpaper = wallpaper
    expect(() => probe.requireVideo('1')).toThrow('optimize.')
  })
})

describe('probeWallpaper and quickTrims', () => {
  beforeEach(() => {
    m.wallpaper = { id: '1', title: 'T', source: 'local', type: 'video', file: 'a.mp4', localPath: '/home/me/videos/a', videoSegments: [{ start: 1, end: 5 }] }
    m.out = streams()
    m.displays = [
      { size: { width: 1920, height: 1080 }, scaleFactor: 1, label: 'DP-1', id: 1 },
      { size: { width: 1920, height: 1080 }, scaleFactor: 1, label: 'DP-2', id: 2 },
      { size: { width: 1280, height: 720 }, scaleFactor: 2, label: '', id: 3 }
    ]
  })

  it('gives the info, the distinct screen sizes and a preview url for mp4 and webm', async () => {
    const result = await probe.probeWallpaper('1')
    expect(result.info.width).toBe(1920)
    expect(result.screens).toEqual([{ name: 'DP-1', width: 1920, height: 1080 }, { name: '3', width: 2560, height: 1440 }])
    expect(result.previewUrl).toBe('wallpaper:///home/me/videos/a/a.mp4')
    expect(result.trim.length).toBeGreaterThan(0)
    m.wallpaper = { ...m.wallpaper, file: 'a.mkv' }
    expect((await probe.probeWallpaper('1')).previewUrl).toBeNull()
  })

  it('lists the videos that have a trim to cut out and skips the rest', async () => {
    const found = await probe.quickTrims(['1'])
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ id: '1', title: 'T' })
    m.wallpaper = { ...m.wallpaper, videoSegments: [] }
    expect(await probe.quickTrims(['1'])).toEqual([])
    m.wallpaper = null
    expect(await probe.quickTrims(['1'])).toEqual([])
  })
})
