import { execFileSync } from 'child_process'
import * as fs from 'fs'
import type { EngineFlags } from '@shared/types'
import { withSupportedTransition } from '@shared/engineFlags'
import { isWaylandSession } from '../utils/platform'
import { buildLweEnvVars, forgetBinaryDetection, getLweBinaryPath } from './lwe-binary'

// what each capability looks like in the engine's --help text, older builds ignore unknown flags
const CAPS = {
  objectList: '--list-objects',
  audioObjectList: '--list-audio-objects',
  effectList: '--list-effects',
  soundVolume: '--sound-volume',
  disableAnimations: '--disable-animations',
  expandCanvas: '--expand-canvas',
  repairAssets: '--repair-assets',
  splitScreen: '--screen-slot',
  span: '--screen-span',
  inputFile: '--input-file',
  controlFile: '--control-file',
  imageFilter: '--image-filter',
  windowBackground: '--window-background',
  windowNormal: '--window-normal',
  ledsServer: '--leds-server',
  ledsNoScene: '--leds-no-scene',
  ledsDevices: '--leds-skip-device',
  fullscreenPauseIgnore: '--fullscreen-pause-ignore-appid',
  alignment: '--alignment-position',
  clamp: '--clamp',
  videoSegments: '--video-segments',
  videoStart: '--video-start',
  weTransitions: 'we-glass-shatter',
  effectHotswap: 'effects=1',
  animationHotswap: 'disable-animations=on',
  hwdecHotswap: 'hwdec=<backend>',
  hrtfHotswap: 'hrtf=<mode>',
  audioInputHotswap: 'audio-input=<source>',
  transitionHotswap: 'transition=<kind>',
  batteryFpsHotswap: 'fps-battery=<fps|off>',
  idlePauseHotswap: 'idle-pause=<minutes>',
  pauseFile: '--pause-file',
  prepareHotswap: 'prepare=<path>'
} as const

type Capability = keyof typeof CAPS

interface HelpProbe {
  stamp: string
  text: string
  retryAt?: number
}

// a disk that is busy at login holds the engine up past the timeout, which says nothing about what it supports
const HELP_RETRY_MS = 60_000

let probe: HelpProbe | null = null

export function resetLweDetection(): void {
  forgetBinaryDetection()
  probe = null
}

// cached --help is tied to the file, the binary can be replaced
function binaryStamp(binaryPath: string): string {
  try {
    const stat = fs.statSync(binaryPath)
    return `${binaryPath}:${stat.ino}:${stat.size}:${stat.mtimeMs}`
  } catch {
    return binaryPath
  }
}

function runHelp(binaryPath: string): string | null {
  try {
    return execFileSync('env', [...buildLweEnvVars(), binaryPath, '--help'], {
      timeout: 5_000,
      encoding: 'utf8',
      maxBuffer: 2 * 1024 * 1024
    })
  } catch {
    return null
  }
}

function currentProbe(): HelpProbe {
  const binaryPath = getLweBinaryPath()
  const stamp = binaryStamp(binaryPath)
  if (probe === null || probe.stamp !== stamp || (probe.retryAt !== undefined && Date.now() >= probe.retryAt)) {
    const text = runHelp(binaryPath)
    probe = text === null ? { stamp, text: '', retryAt: Date.now() + HELP_RETRY_MS } : { stamp, text }
  }
  return probe
}

export function supportsFlag(flag: string): boolean {
  return currentProbe().text.includes(flag)
}

export function supports(cap: Capability): boolean {
  return supportsFlag(CAPS[cap])
}

export function supportsInputFile(): boolean {
  return isWaylandSession() && supports('inputFile')
}

export function supportsPowerHotswap(): boolean {
  return supports('batteryFpsHotswap') && supports('idlePauseHotswap')
}

export function flagsForEngine(flags: EngineFlags): EngineFlags {
  return withSupportedTransition(flags, supports('weTransitions'))
}
