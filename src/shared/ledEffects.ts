import type { LedEffect } from './types'

export const LED_EFFECT_KINDS = ['static', 'gradient', 'breathing', 'cycle', 'wave'] as const satisfies readonly LedEffect['kind'][]

export const DEFAULT_LED_EFFECT: LedEffect = { kind: 'static', color: '#3366ff', color2: '#ff3399', speed: 40 }

type Rgb = [number, number, number]

const isColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)

export function normalizeLedEffect(effect: Partial<LedEffect> | null | undefined): LedEffect {
  const { kind, color, color2, speed } = effect ?? {}
  return {
    kind: LED_EFFECT_KINDS.find((k) => k === kind) ?? DEFAULT_LED_EFFECT.kind,
    color: isColor(color) ? color : DEFAULT_LED_EFFECT.color,
    color2: isColor(color2) ? color2 : DEFAULT_LED_EFFECT.color2,
    speed: typeof speed === 'number' && speed >= 0 && speed <= 100 ? speed : DEFAULT_LED_EFFECT.speed
  }
}

export const isAnimated = ({ kind }: LedEffect): boolean => kind !== 'static' && kind !== 'gradient'

function parse(color: string): Rgb {
  return [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)) as Rgb
}

function hue(turn: number): Rgb {
  const h = (turn - Math.floor(turn)) * 6
  return [5, 3, 1].map((shift) => {
    const k = (h + shift) % 6
    return 255 * (1 - Math.max(0, Math.min(k, 4 - k, 1)))
  }) as Rgb
}

// one round takes 20 s at the slowest and 1 s at the fastest
const roundSec = (speed: number): number => 20 * 0.05 ** (speed / 100)

function colorAt(effect: LedEffect, place: number, timeSec: number): Rgb {
  const round = timeSec / roundSec(effect.speed)
  const color = parse(effect.color)
  switch (effect.kind) {
    case 'static':
      return color
    case 'gradient': {
      const end = parse(effect.color2)
      return color.map((from, i) => from + (end[i] - from) * place) as Rgb
    }
    case 'breathing':
      return color.map((c) => c * (0.5 - 0.5 * Math.cos(round * 2 * Math.PI))) as Rgb
    case 'cycle':
      return hue(round)
    case 'wave':
      return hue(place - round)
  }
}

/** Three bytes per led, `places` says how far along its zone each one sits (0-1) */
export function effectFrame(effect: LedEffect, places: readonly number[], timeSec: number, brightness: number): Uint8Array {
  const out = new Uint8Array(places.length * 3)
  places.forEach((place, led) => {
    colorAt(effect, place, timeSec).forEach((value, i) => { out[led * 3 + i] = Math.round((value * brightness) / 100) })
  })
  return out
}
