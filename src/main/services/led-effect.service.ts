import { effectFrame, isAnimated } from '@shared/ledEffects'
import { validLedServer } from '@shared/leds'
import type { LedEffectStatus, LedSettings } from '@shared/types'
import { getLeds } from './config.service'
import { showRestored } from './display-restore'
import { getScreenAssignments } from './display.service'
import { getWallpaper } from './library-store'
import { launchedWithLeds } from './lwe-hotswap'
import { liveInstances } from './lwe-instances'
import { OPENRGB_PROTOCOL, connectOpenRgb, type OpenRgbConnection, type OpenRgbDevice } from './openrgb'

const CHECK_MS = 3000
// updating the server is what the settings ask for, nothing else tells when that happened
const OLD_SERVER_CHECK_MS = 30_000
const FRAME_MS = 33
const REDUCED_FRAME_MS = 66

interface Target {
  device: OpenRgbDevice
  last: Uint8Array | null
}

let connection: OpenRgbConnection | null = null
let connectedTo = ''
let targets: Target[] = []
let frameTimer: NodeJS.Timeout | undefined
let checkTimer: NodeJS.Timeout | undefined
let notBefore = 0
let status: LedEffectStatus = { state: 'off', devices: 0 }

export function getLedEffectStatus(): LedEffectStatus {
  return status
}

const wanted = (leds: LedSettings): boolean => leds.enabled && leds.source === 'effect'

function disconnect(): void {
  clearTimeout(frameTimer)
  connection?.close()
  connection = null
  targets = []
}

function leave(state: LedEffectStatus['state']): void {
  disconnect()
  status = { state, devices: 0 }
}

function sendFrame(): void {
  clearTimeout(frameTimer)
  if (!connection || targets.length === 0) return
  const { effect, brightness, reduceFps } = getLeds()
  // a slow server gets fewer frames, not a growing queue
  if (!connection.busy()) {
    const now = Date.now() / 1000
    for (const target of targets) {
      const colors = effectFrame(effect, target.device.places, now, brightness)
      if (target.last && Buffer.compare(target.last, colors) === 0) continue
      connection.setColors(target.device, colors)
      target.last = colors
    }
  }
  // devices keep a color that stands still, nothing more is sent to them
  if (isAnimated(effect) || connection.busy()) frameTimer = setTimeout(sendFrame, reduceFps ? REDUCED_FRAME_MS : FRAME_MS)
}

function takeDevices(found: OpenRgbDevice[], protocol: number): void {
  if (protocol < OPENRGB_PROTOCOL) {
    leave('oldServer')
    notBefore = Date.now() + OLD_SERVER_CHECK_MS
    return
  }
  const { devices: modes } = getLeds()
  targets = []
  for (const device of found) {
    if (device.places.length === 0 || modes[device.name] === 'skip') continue
    connection?.takeOver(device)
    if (modes[device.name] === 'off') connection?.setColors(device, new Uint8Array(device.places.length * 3))
    else targets.push({ device, last: null })
  }
  status = { state: 'running', devices: targets.length }
  sendFrame()
}

function connect(leds: LedSettings): void {
  if (status.state !== 'noServer' && status.state !== 'oldServer') status = { state: 'connecting', devices: 0 }
  const own: OpenRgbConnection = connectOpenRgb(validLedServer(leds.server), {
    onDevices: (devices, protocol) => { if (connection === own) takeDevices(devices, protocol) },
    onClose: () => {
      if (connection !== own) return
      leave('noServer')
    }
  })
  connection = own
}

function check(): void {
  clearTimeout(checkTimer)
  const leds = getLeds()
  if (!wanted(leds)) {
    leave('off')
    notBefore = 0
    return
  }
  // two senders would make the devices flicker between them
  if (liveInstances().some(launchedWithLeds)) {
    leave('waiting')
  } else if (!connection && Date.now() >= notBefore) connect(leds)
  checkTimer = setTimeout(check, CHECK_MS)
}

async function restartFeedingEngines(): Promise<void> {
  const assignments = getScreenAssignments()
  for (const { screen } of liveInstances().filter(launchedWithLeds)) {
    const shown = assignments.find((a) => a.screen === screen)
    const wallpaper = shown && !shown.split && !shown.span ? getWallpaper(shown.wallpaperId) : null
    if (!wallpaper) continue
    await showRestored(wallpaper, screen).catch((err: unknown) => {
      console.warn(`[LEDs] Could not restart the wallpaper on ${screen}:`, err)
    })
  }
}

let restarting: Promise<void> | null = null

// the devices are sorted into on, off and left alone when the connection opens
const targetOf = ({ server, devices }: LedSettings): string => JSON.stringify([server, devices])

export function ledSettingsChanged(): void {
  const leds = getLeds()
  const target = targetOf(leds)
  if (target !== connectedTo) {
    connectedTo = target
    disconnect()
    if (status.state === 'oldServer') status = { state: 'connecting', devices: 0 }
    notBefore = 0
  }
  check()
  if (status.state === 'running') sendFrame()
  if (status.state === 'waiting') restarting ??= restartFeedingEngines().finally(() => {
    restarting = null
    check()
  })
}

export function initLedEffect(): void {
  connectedTo = targetOf(getLeds())
  check()
}

export function stopLedEffect(): void {
  clearTimeout(checkTimer)
  disconnect()
}
