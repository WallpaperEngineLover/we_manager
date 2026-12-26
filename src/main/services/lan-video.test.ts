import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LweInstance } from './lwe-instances'

const h = vi.hoisted(() => ({ instances: [] as unknown[], sent: [] as (number | null)[], wallpaper: {} as Record<string, unknown> }))
vi.mock('../utils/video', () => ({ wallpaperVideoDuration: async () => 10 }))
vi.mock('./library-store', () => ({ getWallpaper: () => h.wallpaper }))
vi.mock('./lwe-features', () => ({ supports: () => true }))
vi.mock('./lwe-instances', () => ({
  instanceCovering: (screen: string) => (h.instances as LweInstance[]).find((i) => i.screen === screen),
  liveInstances: () => h.instances,
  stillRuns: () => true
}))
vi.mock('./lwe-hotswap', () => ({
  seekLweVideo: async (_inst: unknown, position: () => number | null) => {
    h.sent.push(position())
    return true
  }
}))

import { alignVideo, videoPosition } from './lan-video'

const NOW = 1_000_000
const engine = (extra: Partial<LweInstance> = {}) => {
  h.instances = [{ screen: 'DP-1', wallpaperPath: '/w', shownAt: NOW - 1000, paused: false, ...extra }]
}

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(NOW)
  h.sent = []
  h.wallpaper = { id: '1', type: 'video', localPath: '/w' }
})

describe('following the video of a server', () => {
  it('moves to the same place in the loop, once', async () => {
    engine()
    await alignVideo('1', NOW - 23_000)
    await alignVideo('1', NOW - 23_000)
    expect(h.sent).toEqual([3])
  })

  it('counts with the speed and the parts that play', async () => {
    engine()
    h.wallpaper = { ...h.wallpaper, playbackSpeed: 2, videoSegments: [{ start: 1, end: 3 }, { start: 6, end: 8 }] }
    await alignVideo('1', NOW - 3500)
    expect(h.sent).toEqual([7])
  })

  it('leaves close, paused, unshown and other wallpapers alone', async () => {
    for (const extra of [{ shownAt: NOW - 4900 }, { paused: true }, { shownAt: null }, { wallpaperPath: '/other' }]) {
      engine(extra)
      await alignVideo('1', NOW - 5000)
    }
    engine()
    h.wallpaper = { ...h.wallpaper, type: 'scene' }
    await alignVideo('1', NOW - 5000)
    expect(h.sent).toEqual([])
  })

  it('tells how long a video has been running', () => {
    engine()
    h.instances.unshift({ screen: 'DP-2', wallpaperPath: '/w', shownAt: NOW - 9000, paused: false })
    expect(videoPosition('1', 'DP-1')).toEqual({ itemId: '1', elapsedMs: 1000 })
    engine({ paused: true })
    expect(videoPosition('1', 'DP-1')).toBeNull()
  })
})
