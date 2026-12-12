import { describe, expect, it, vi } from 'vitest'

vi.mock('./library-disk', () => ({ getDirSize: () => 0, getDirSizeAsync: async () => 0 }))
vi.mock('./workshop.service', () => ({ getWorkshopDetails: async () => new Map() }))
vi.mock('./steam.service', () => ({ isSteamRunning: () => false, getItemDownloadStatus: () => null }))

const { normalizeType } = await import('./library-meta')

describe('normalizeType', () => {
  it('reads the declared type', () => {
    expect(normalizeType('Video', 'clip.mp4')).toBe('video')
    expect(normalizeType('web', 'index.html')).toBe('web')
    expect(normalizeType(undefined, 'scene.json')).toBe('scene')
    expect(normalizeType('image')).toBe('image')
  })

  it('takes a picture as the main file for a still image whatever the type says', () => {
    expect(normalizeType('scene', 'photo.JPG')).toBe('image')
    expect(normalizeType(undefined, 'a.b.jfif')).toBe('image')
    expect(normalizeType('video', 'pic.png')).toBe('image')
    expect(normalizeType('scene', 'png')).toBe('scene')
    expect(normalizeType('scene', 'scene.pkg')).toBe('scene')
  })
})
