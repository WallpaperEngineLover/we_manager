import { describe, expect, it } from 'vitest'
import { DEFAULT_LED_EFFECT, effectFrame, normalizeLedEffect } from './ledEffects'
import type { LedEffect } from './types'

const frame = (effect: Partial<LedEffect>, places: number[], time = 0, brightness = 100) =>
  [...effectFrame({ ...DEFAULT_LED_EFFECT, color: '#ff8000', color2: '#0080ff', ...effect }, places, time, brightness)]

describe('LED effects', () => {
  it('fill every led, run a gradient along the zone and take the brightness', () => {
    expect(frame({ kind: 'static' }, [0, 1])).toEqual([255, 128, 0, 255, 128, 0])
    expect(frame({ kind: 'static' }, [0], 0, 50)).toEqual([128, 64, 0])
    expect(frame({ kind: 'gradient' }, [0, 1])).toEqual([255, 128, 0, 0, 128, 255])
  })

  it('breathe from dark to the color and back in one round', () => {
    // speed 100 is one round per second
    const at = (time: number) => frame({ kind: 'breathing', speed: 100 }, [0], time)
    expect(at(0)).toEqual([0, 0, 0])
    expect(at(0.5)).toEqual([255, 128, 0])
    expect(at(1)).toEqual([0, 0, 0])
  })

  it('go through the hues, all leds together or as a wave', () => {
    expect(frame({ kind: 'cycle', speed: 100 }, [0, 1], 0)).toEqual([255, 0, 0, 255, 0, 0])
    expect(frame({ kind: 'cycle', speed: 100 }, [0], 1 / 3)).toEqual([0, 255, 0])
    expect(frame({ kind: 'wave' }, [0, 1 / 3, 2 / 3])).toEqual([255, 0, 0, 0, 255, 0, 0, 0, 255])
  })

  it('fall back on values a config file should not hold', () => {
    expect(normalizeLedEffect({ kind: 'x' as never, color: 'red', speed: 900 })).toEqual(DEFAULT_LED_EFFECT)
  })
})
