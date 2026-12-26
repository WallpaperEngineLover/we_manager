import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_LEDS } from '@shared/leds'
import type { LedSettings } from '@shared/types'
import type { OpenRgbDevice } from './openrgb'

const h = vi.hoisted(() => ({
  leds: {} as unknown,
  instances: [] as { screen: string; launchKey: string }[],
  connections: [] as { handlers: { onDevices: (d: unknown[], v: number) => void; onClose: (e: Error) => void }; calls: string[]; closed: boolean }[],
  shown: [] as string[]
}))
vi.mock('./config.service', () => ({ getLeds: () => h.leds }))
vi.mock('./lwe-args', () => ({ validLedServer: (server: string) => server }))
vi.mock('./lwe-instances', () => ({ liveInstances: () => h.instances }))
vi.mock('./library-store', () => ({ getWallpaper: (id: string) => ({ id }) }))
vi.mock('./display.service', () => ({
  getScreenAssignments: () => [{ screen: 'DP-1', wallpaperId: 'w', split: false, span: null }]
}))
vi.mock('./display-restore', () => ({
  showRestored: async (wallpaper: { id: string }, screen: string) => {
    h.shown.push(`${wallpaper.id} ${screen}`)
    h.instances = []
  }
}))
vi.mock('./openrgb', () => ({
  OPENRGB_PROTOCOL: 3,
  connectOpenRgb: (_server: string, handlers: (typeof h.connections)[number]['handlers']) => {
    const own = { handlers, calls: [] as string[], closed: false }
    h.connections.push(own)
    return {
      takeOver: ({ name }: OpenRgbDevice) => { own.calls.push(`take ${name}`) },
      setColors: ({ name }: OpenRgbDevice, rgb: Uint8Array) => { own.calls.push(`${name} ${[...rgb].join()}`) },
      busy: () => false,
      close: () => { own.closed = true }
    }
  }
}))

const service = await import('./led-effect.service')

const settings = (patch: Partial<LedSettings>) => {
  h.leds = { ...DEFAULT_LEDS, enabled: true, source: 'effect', effect: { ...DEFAULT_LEDS.effect, color: '#010203' }, ...patch }
}
const device = (name: string, index: number): OpenRgbDevice => ({ index, name, places: [0.5] })
const last = () => h.connections.at(-1)!

beforeEach(() => {
  vi.useFakeTimers()
  h.instances = []
  h.connections = []
  h.shown = []
  settings({})
})
afterEach(() => {
  service.stopLedEffect()
  h.leds = { ...DEFAULT_LEDS }
  service.ledSettingsChanged()
  vi.useRealTimers()
})

describe('own LED colors', () => {
  it('sends a still color once, darkens devices that are off and leaves skipped ones alone', async () => {
    settings({ devices: { Headset: 'off', Mouse: 'skip' } })
    service.initLedEffect()
    last().handlers.onDevices([device('Keys', 0), device('Headset', 1), device('Mouse', 2)], 3)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(last().calls).toEqual(['take Keys', 'take Headset', 'Headset 0,0,0', 'Keys 1,2,3'])
    expect(service.getLedEffectStatus()).toEqual({ state: 'running', devices: 1 })

    settings({ devices: { Headset: 'off', Mouse: 'skip' }, effect: { ...DEFAULT_LEDS.effect, color: '#040506' } })
    service.ledSettingsChanged()
    expect(last().calls.at(-1)).toBe('Keys 4,5,6')
    expect(h.connections).toHaveLength(1)
  })

  it('keeps sending while an effect moves', async () => {
    settings({ effect: { ...DEFAULT_LEDS.effect, kind: 'cycle', speed: 100 } })
    service.initLedEffect()
    last().handlers.onDevices([device('Keys', 0)], 3)
    await vi.advanceTimersByTimeAsync(1000)
    expect(last().calls.length).toBeGreaterThan(20)
  })

  it('tries a missing server again and says so', async () => {
    service.initLedEffect()
    last().handlers.onClose(new Error('ECONNREFUSED'))
    expect(service.getLedEffectStatus().state).toBe('noServer')
    await vi.advanceTimersByTimeAsync(3100)
    expect(h.connections).toHaveLength(2)
    expect(service.getLedEffectStatus().state).toBe('noServer')
  })

  it('notices that a server that was too old got updated', async () => {
    service.initLedEffect()
    last().handlers.onDevices([device('Keys', 0)], 2)
    expect(service.getLedEffectStatus().state).toBe('oldServer')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(h.connections).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(h.connections).toHaveLength(2)
    expect(service.getLedEffectStatus().state).toBe('oldServer')
    last().handlers.onDevices([device('Keys', 0)], 3)
    expect(service.getLedEffectStatus()).toEqual({ state: 'running', devices: 1 })
  })

  it('restarts a wallpaper whose engine feeds the devices before it takes them', async () => {
    h.instances = [{ screen: 'DP-1', launchKey: JSON.stringify({ leds: { enabled: true } }) }]
    service.ledSettingsChanged()
    expect(h.connections).toHaveLength(0)
    expect(service.getLedEffectStatus().state).toBe('waiting')
    await vi.advanceTimersByTimeAsync(0)
    expect(h.shown).toEqual(['w DP-1'])
    expect(h.connections).toHaveLength(1)
  })

  it('lets go when it is switched off', () => {
    service.initLedEffect()
    settings({ source: 'wallpaper' })
    service.ledSettingsChanged()
    expect(last().closed).toBe(true)
    expect(service.getLedEffectStatus().state).toBe('off')
  })
})
