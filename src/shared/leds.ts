import type { LedSettings } from './types'

export const DEFAULT_LEDS: LedSettings = {
  enabled: false,
  server: '127.0.0.1:6742',
  brightness: 100,
  boost: true,
  reduceFps: false,
  scene: true,
  video: true,
  sourceMonitor: ''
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
    sourceMonitor: leds?.sourceMonitor ?? DEFAULT_LEDS.sourceMonitor
  }
}
