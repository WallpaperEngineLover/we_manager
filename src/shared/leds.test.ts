import { describe, expect, it } from 'vitest'
import { DEFAULT_LEDS, normalizeLeds } from './leds'

describe('normalizeLeds', () => {
  it('fills in whatever an older config lacks', () => {
    const old = { enabled: true, server: 'led.local:6743', brightness: 40, boost: false, reduceFps: true }
    expect(normalizeLeds(old)).toEqual({ ...old, scene: true, video: true, sourceMonitor: '', devices: {}, source: 'wallpaper', effect: DEFAULT_LEDS.effect })
  })

  it('keeps explicit values and falls back on nothing', () => {
    expect(normalizeLeds({ scene: false, sourceMonitor: 'DP-1' })).toMatchObject({ scene: false, sourceMonitor: 'DP-1', brightness: 100 })
    expect(normalizeLeds(undefined)).toEqual(DEFAULT_LEDS)
    expect(normalizeLeds({ devices: { a: 'off', b: 'skip', c: 'on' as never } }).devices).toEqual({ a: 'off', b: 'skip' })
  })
})
