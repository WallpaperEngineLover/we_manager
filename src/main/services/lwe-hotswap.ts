import * as fs from 'fs'
import type {
  HotswapSettings,
  EngineFlags,
  ScreenTarget,
  HwdecBackend,
  HrtfMode,
  TransitionDuration,
  TransitionMode,
  BatteryFps,
  IdlePause
} from '@shared/types'
import {
  getLeds,
  getFullscreenPauseIgnore,
  getLoader,
  getDefaultAudioSensitivity,
  getDisablePuppetAnimation,
  getScriptLimits,
  getDisabledScreens,
  getDisplayMode,
  getFreshProcessOnPathChange,
  getDefaultWallpaperVolume
} from './config.service'
import { DEFAULT_LWE_FPS } from '@shared/constants'
import { DEFAULT_ALIGNMENT, alignmentValue } from '@shared/alignment'
import { engineFlagArgs } from '@shared/engineFlags'
import { imageAdjustmentLines } from '@shared/imageAdjustments'
import { formatVideoSegments } from '@shared/videoTrim'
import { setTimeout as sleep } from 'timers/promises'
import { ALL_SCREENS, type LweLaunchOptions } from './lwe-args'
import { flagsForEngine, supports, supportsPowerHotswap } from './lwe-features'
import {
  type LweInstance,
  controlFileReachable,
  coveredScreens,
  getControlFilePath,
  liveInstances,
  persistInstances,
  signalEngine,
  stillRuns,
  untilListening
} from './lwe-instances'
import { serialQueue } from '../utils/concurrency'

// what a hotswap can't change, a differing engine is restarted
export function launchKey(options: LweLaunchOptions): string {
  const flags = flagsForEngine(options.engineFlags ?? {})
  return JSON.stringify({
    // a hotswap would put its wallpaper into every slot
    split: options.split ?? null,
    // the screens themselves come from the compositor, which a key evaluated on every switch must not ask
    span: options.span ?? (getDisplayMode() === 'span' && (options.screen === undefined || options.screen === ALL_SCREENS) ? { unchecked: getDisabledScreens() } : null),
    customArgs: options.customArgs?.trim() ?? '',
    disabledEffects: supports('effectHotswap') ? [] : (options.disabledEffects ?? []),
    enabledEffects: supports('effectHotswap') ? [] : (options.enabledEffects ?? []),
    disableAnimations: supports('animationHotswap') ? false : !!flags.disableAnimations,
    // the clamp mode is read when the process starts
    clampMode: options.clampMode ?? 'border',
    // read when the process starts, a hotswap can't change them
    scriptLimits: getScriptLimits(),
    loader: getLoader(),
    leds: getLeds(),
    fullscreenPauseIgnore: getFullscreenPauseIgnore(),
    disablePuppetAnimation: getDisablePuppetAnimation(),
    flags: engineFlagArgs({
      ...flags,
      ...(supports('hwdecHotswap') ? { hwdec: undefined } : {}),
      ...(supports('hrtfHotswap') ? { hrtf: undefined } : {}),
      ...(supports('audioInputHotswap')
        ? { audioInput: undefined, audioInputVolume: undefined, audioInputThreshold: undefined }
        : {}),
      ...(supports('transitionHotswap') ? { transition: undefined, transitionDuration: undefined } : {}),
      ...(supportsPowerHotswap() ? { batteryFps: undefined, idlePause: undefined } : {})
    })
  })
}

export interface HotswapOptions extends HotswapSettings {
  path?: string
  fps?: number
  disabledEffects?: string[]
  enabledEffects?: string[]
  disableAnimations?: boolean
  hwdec?: HwdecBackend
  hrtf?: HrtfMode
  audioInput?: string
  audioInputVolume?: number
  audioInputThreshold?: number
  transition?: TransitionMode
  transitionDuration?: TransitionDuration
  batteryFps?: BatteryFps
  idlePause?: IdlePause
}

type LineRule = (options: HotswapOptions) => string | string[] | undefined

const onOff = (on: boolean): string => (on ? 'on' : 'off')

function setting<K extends keyof HotswapOptions>(key: K, line: (value: NonNullable<HotswapOptions[K]>) => string): LineRule {
  return (options) => {
    const value = options[key]
    return value === undefined ? undefined : line(value as NonNullable<HotswapOptions[K]>)
  }
}

// the engine's lists are replaced when either one is sent, even empty
function listRule(marker: string, disableKey: 'disabledObjects' | 'disabledEffects', enableKey: 'enabledObjects' | 'enabledEffects', disable: string, enable: string): LineRule {
  return (options) => {
    if (options[disableKey] === undefined && options[enableKey] === undefined) return undefined
    return [
      marker,
      ...(options[disableKey] ?? []).map((id) => `${disable}=${id}`),
      ...(options[enableKey] ?? []).map((id) => `${enable}=${id}`)
    ]
  }
}

function mapRule(key: 'propertyOverrides' | 'audioSensitivity' | 'soundVolume', name: string): LineRule {
  return (options) => Object.entries(options[key] ?? {}).map(([id, value]) => `${name}=${id}=${value}`)
}

const LINE_RULES: LineRule[] = [
  setting('path', (v) => `path=${v}`),
  listRule('layers=1', 'disabledObjects', 'enabledObjects', 'disable-object', 'enable-object'),
  listRule('effects=1', 'disabledEffects', 'enabledEffects', 'disable-effect', 'enable-effect'),
  setting('disableAnimations', (v) => `disable-animations=${onOff(v)}`),
  setting('hwdec', (v) => `hwdec=${v}`),
  setting('hrtf', (v) => `hrtf=${v}`),
  setting('audioInput', (v) => `audio-input=${v}`),
  setting('audioInputVolume', (v) => `audio-input-volume=${v}`),
  setting('audioInputThreshold', (v) => `audio-input-threshold=${v}`),
  setting('transition', (v) => `transition=${v}`),
  setting('transitionDuration', (v) => `transition-duration=${v}`),
  setting('batteryFps', (v) => `fps-battery=${v}`),
  setting('idlePause', (v) => `idle-pause=${v}`),
  setting('volume', (v) => `volume=${v}`),
  setting('fps', (v) => `fps=${v}`),
  // on/off keeps engines without the disabled mode working
  setting('xray', (v) => `xray=${v === 'full' ? 'on' : v === 'normal' ? 'off' : v}`),
  setting('scaling', (v) => `scaling=${v}`),
  setting('zoom', (v) => `zoom=${v}`),
  (o) => (o.offsetX !== undefined || o.offsetY !== undefined ? `offset=${o.offsetX ?? 0},${o.offsetY ?? 0}` : undefined),
  (o) => (o.alignment !== undefined && supports('alignment') ? `alignment=${alignmentValue(o.alignment)}` : undefined),
  setting('disableParallax', (v) => `disable-parallax=${onOff(v)}`),
  setting('expandCanvas', (v) => `expand-canvas=${onOff(v)}`),
  (o) => (o.repairAssets !== undefined && supports('repairAssets') ? `repair-assets=${onOff(o.repairAssets)}` : undefined),
  setting('cornerColor', (v) => `corner-color=${v}`),
  (o) => imageAdjustmentLines(o.imageAdjustments),
  setting('speed', (v) => `speed=${v}`),
  setting('videoSegments', (v) => `video-segments=${v.length ? formatVideoSegments(v) : 'none'}`),
  setting('videoSeek', (v) => `video-seek=${v}`),
  setting('audioScreen', (v) => `audio-screen=${v}`),
  setting('ambientVolume', (v) => `ambient-volume=${v}`),
  mapRule('propertyOverrides', 'property'),
  mapRule('audioSensitivity', 'audio-sensitivity'),
  mapRule('soundVolume', 'sound-volume')
]

/** Object lists replace the engine's when present (even empty). Every property key is sent */
export function buildHotswapLines(options: HotswapOptions): string[] {
  const lines = LINE_RULES.flatMap((rule) => rule(options) ?? [])
  const whole = lines.filter((line) => !/[\r\n]/.test(line))
  if (whole.length !== lines.length) console.warn('[LWE] Left out control lines holding a line break')
  return whole
}

// engines sharing the control file must read a request before the next overwrites it
const HOTSWAP_SETTLE_MS = 1000

const lastSignals = new Map<string, { pid: number; at: number; keys: string }>()

const PREPARE_KEYS = 'prepare'

const inSignalQueue = serialQueue()

interface SignalRequest {
  keys: string
  lines: string[]
  sent?: Promise<boolean>
}

const heldBack = new WeakMap<LweInstance, SignalRequest>()

function signalInstance(inst: LweInstance, lines: string[]): Promise<boolean> {
  if (!controlFileReachable(inst)) return Promise.resolve(false)
  const file = inst.controlFile ?? getControlFilePath()
  const loading = untilListening(inst)
  const keys = lines.map((line) => line.slice(0, line.lastIndexOf('='))).join()
  const waiting = heldBack.get(inst)
  // a slider dragged meanwhile: only its last values are worth sending
  if (loading && waiting?.keys === keys) {
    waiting.lines = lines
    return waiting.sent!
  }

  const request: SignalRequest = { keys, lines }
  const seen = lastSignals.get(file)
  const send = async (): Promise<boolean> => {
    const last = lastSignals.get(file)
    // one that was sent while this one waited, or other keys to the same engine, may not have been read yet;
    // an unread prepare may be replaced, it only saves time
    if (last && (last.pid !== inst.pid || last !== seen || (last.keys !== keys && last.keys !== PREPARE_KEYS))) {
      const wait = last.at + HOTSWAP_SETTLE_MS - Date.now()
      if (wait > 0) await sleep(wait)
    }
    if (heldBack.get(inst) === request) heldBack.delete(inst)
    // the wait can outlast the engine, and its control file may be its replacement's by now
    if (!stillRuns(inst)) return false
    try {
      fs.writeFileSync(file, request.lines.join('\n') + '\n')
      signalEngine(inst, 'SIGUSR1')
      lastSignals.set(file, { pid: inst.pid, at: Date.now(), keys })
      console.log(`[LWE] Hotswap sent to ${inst.screen}:`, request.lines.join(' '))
      return true
    } catch (err) {
      console.error('[LWE] Hotswap failed:', err)
      return false
    }
  }
  if (!loading) return inSignalQueue(send)
  request.sent = loading.then((listening) => {
    // a wait that timed out must not hand its failure to the next request for the same keys
    if (!listening && heldBack.get(inst) === request) heldBack.delete(inst)
    return listening && inSignalQueue(send)
  })
  heldBack.set(inst, request)
  return request.sent
}

/**
 * One change per call, engines hold a single pending request. Targets the screens, else engines showing
 * `wallpaperPath`, else all. xray has no launch flag, so it always goes here.
 */
export async function hotswapLweSettings(
  options: HotswapOptions,
  target: { screens?: ScreenTarget[]; wallpaperPath?: string } = {}
): Promise<boolean> {
  const lines = buildHotswapLines(options)
  if (lines.length === 0) return false

  let targets = liveInstances()
  if (target.screens) targets = targets.filter((i) => coveredScreens(i).some((s) => target.screens!.includes(s)))
  else if (target.wallpaperPath) targets = targets.filter((i) => i.wallpaperPath === target.wallpaperPath)
  if (targets.length === 0) return false

  const delivered = await Promise.all(
    targets.map(async (inst) => {
      // a split screen's engine runs its first slot's wallpaper, settings for it go only there
      if (!(await signalInstance(inst, inst.split ? [`screen=${inst.screen}#1`, ...lines] : lines))) return false
      if (options.path !== undefined) {
        inst.wallpaperPath = options.path
        inst.swappedAt = Date.now()
      }
      return true
    })
  )
  const sent = delivered.includes(true)
  if (sent && options.path !== undefined) persistInstances()
  return sent
}

// the build last sent to each engine; a swap since then has used it up (a new engine is a new key)
const prepared = new WeakMap<LweInstance, { path: string; wallpaperPath: string; swappedAt: number | null }>()

function alreadyPrepared(inst: LweInstance, path: string): boolean {
  const last = prepared.get(inst)
  return last?.path === path && last.wallpaperPath === inst.wallpaperPath && last.swappedAt === inst.swappedAt
}

export async function prepareLweWallpaper(wallpaperPath: string, screens?: ScreenTarget[]): Promise<boolean> {
  // released engines log every unknown key
  if (!supports('prepareHotswap') || getFreshProcessOnPathChange()) return false
  let targets = liveInstances().filter((i) => !alreadyPrepared(i, wallpaperPath))
  if (screens) targets = targets.filter((i) => coveredScreens(i).some((s) => screens.includes(s)))
  const sent = await Promise.all(
    targets.map(async (inst) => {
      const state = { wallpaperPath: inst.wallpaperPath, swappedAt: inst.swappedAt }
      const ok = await signalInstance(inst, [`prepare=${wallpaperPath}`])
      if (ok) prepared.set(inst, { path: wallpaperPath, ...state })
      return ok
    })
  )
  return sent.includes(true)
}

export function liveEngineFlagOptions(
  engineFlags: EngineFlags
): Pick<
  HotswapOptions,
  | 'hwdec'
  | 'hrtf'
  | 'audioInput'
  | 'audioInputVolume'
  | 'audioInputThreshold'
  | 'transition'
  | 'transitionDuration'
  | 'batteryFps'
  | 'idlePause'
> {
  const flags = flagsForEngine(engineFlags)
  return {
    ...(supports('hwdecHotswap') ? { hwdec: flags.hwdec ?? 'auto' } : {}),
    ...(supports('hrtfHotswap') ? { hrtf: flags.hrtf ?? 'auto' } : {}),
    ...(supports('audioInputHotswap')
      ? {
          audioInput: flags.audioInput ?? 'default',
          audioInputVolume: flags.audioInputVolume ?? 50,
          audioInputThreshold: flags.audioInputThreshold ?? 0
        }
      : {}),
    ...(supports('transitionHotswap')
      ? {
          transition: flags.transition ?? 'none',
          transitionDuration: flags.transitionDuration ?? '600'
        }
      : {}),
    ...(supportsPowerHotswap() ? { batteryFps: flags.batteryFps ?? 'off', idlePause: flags.idlePause ?? 'off' } : {})
  }
}

export function hotswapOptionsFor(wallpaperPath: string, options: LweLaunchOptions): HotswapOptions {
  const defaultSensitivity = getDefaultAudioSensitivity()
  return {
    path: wallpaperPath,
    // a path swap drops the previous wallpaper's overrides
    disabledObjects: options.disabledObjects ?? [],
    enabledObjects: options.enabledObjects ?? [],
    fps: options.fps ?? DEFAULT_LWE_FPS,
    xray: options.xrayMode,
    scaling: options.scalingMode ?? 'default',
    zoom: options.zoom ?? 1,
    offsetX: options.offsetX ?? 0,
    offsetY: options.offsetY ?? 0,
    alignment: options.alignment ?? DEFAULT_ALIGNMENT,
    disableParallax: options.disableParallax ?? false,
    expandCanvas: options.expandCanvas ?? false,
    repairAssets: options.repairAssets ?? false,
    cornerColor: options.cornerColor ?? '000000',
    imageAdjustments: options.imageAdjustments,
    speed: options.speed ?? 1,
    // a path swap drops the trim
    videoSegments: options.videoSegments?.length ? options.videoSegments : undefined,
    propertyOverrides: options.propertyOverrides ?? {},
    audioSensitivity: {
      ...(defaultSensitivity !== 1 ? { '*': defaultSensitivity } : {}),
      ...options.audioSensitivity
    },
    soundVolume: options.soundVolume ?? {},
    // a swap that sends no volume keeps the previous wallpaper's level, muted included
    volume: options.volume ?? getDefaultWallpaperVolume(),
    ...(supports('effectHotswap')
      ? { disabledEffects: options.disabledEffects ?? [], enabledEffects: options.enabledEffects ?? [] }
      : {}),
    ...(supports('animationHotswap') ? { disableAnimations: !!options.engineFlags?.disableAnimations } : {}),
    ...liveEngineFlagOptions(options.engineFlags ?? {})
  }
}

export function canHotswapExisting(
  existing: { wallpaperPath: string; launchKey: string; controlFile: string | null } | undefined,
  options: { forceFresh?: boolean; customArgs?: string },
  key: string,
  wallpaperPath: string,
  liveCount: number,
  freshProcessOnPathChange: boolean
): boolean {
  if (options.forceFresh || !!options.customArgs?.trim()) return false
  if (!existing || existing.launchKey !== key) return false
  if (existing.controlFile === null && liveCount !== 1) return false
  if (freshProcessOnPathChange && existing.wallpaperPath !== wallpaperPath) return false
  return true
}
