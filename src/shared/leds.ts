import { DEFAULT_LED_EFFECT, normalizeLedEffect } from './ledEffects'
import type { LedDeviceMode, LedSettings } from './types'

export const DEFAULT_LEDS: LedSettings = {
  enabled: false,
  server: '127.0.0.1:6742',
  brightness: 100,
  boost: true,
  reduceFps: false,
  scene: true,
  video: true,
  sourceMonitor: '',
  devices: {},
  source: 'wallpaper',
  effect: DEFAULT_LED_EFFECT
}

export function validLedServer(value: string): string {
  const server = value.trim()
  const match = /^([^\s:]+)(?::(\d{1,5}))?$/.exec(server)
  if (!match) return DEFAULT_LEDS.server
  if (match[2] !== undefined && (Number(match[2]) < 1 || Number(match[2]) > 65535)) return DEFAULT_LEDS.server
  return server
}

function ownDevices(devices: unknown): Record<string, LedDeviceMode> {
  const entries = Object.entries((devices ?? {}) as Record<string, unknown>)
  return Object.fromEntries(entries.filter((e): e is [string, LedDeviceMode] => !!e[0] && (e[1] === 'off' || e[1] === 'skip')))
}

export function normalizeLeds(leds: Partial<LedSettings> | null | undefined): LedSettings {
  return {
    enabled: leds?.enabled ?? DEFAULT_LEDS.enabled,
    server: leds?.server ?? DEFAULT_LEDS.server,
    brightness: leds?.brightness ?? DEFAULT_LEDS.brightness,
    boost: leds?.boost ?? DEFAULT_LEDS.boost,
    reduceFps: leds?.reduceFps ?? DEFAULT_LEDS.reduceFps,
    scene: leds?.scene ?? DEFAULT_LEDS.scene,
    video: leds?.video ?? DEFAULT_LEDS.video,
    sourceMonitor: leds?.sourceMonitor ?? DEFAULT_LEDS.sourceMonitor,
    devices: ownDevices(leds?.devices),
    source: leds?.source === 'effect' ? 'effect' : 'wallpaper',
    effect: normalizeLedEffect(leds?.effect)
  }
}
