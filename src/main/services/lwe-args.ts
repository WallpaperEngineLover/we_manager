import type {
  EngineFlags,
  ScreenTarget,
  SplitLayout,
  XrayMode,
  ClampMode,
  WallpaperAlignment
} from '@shared/types'
import { getConnectedScreens, getMirroredScreens, getScreenGeometry } from '../utils/platform'
import {
  getAudioScreen,
  getAmbientVolume,
  getEngineLeds,
  getFullscreenPauseIgnore,
  getDefaultAudioSensitivity,
  getDisablePuppetAnimation,
  getDisabledScreens,
  getDisplayMode
} from './config.service'
import { alignmentArgs } from '@shared/alignment'
import { engineFlagArgs, filterSupportedArgs } from '@shared/engineFlags'
import { imageAdjustmentArgs, type ImageAdjustments } from '@shared/imageAdjustments'
import { formatVideoSegments, type VideoSegment } from '@shared/videoTrim'
import { validLedServer } from '@shared/leds'
import { findWeAssetsDir } from './lwe-binary'
import { flagsForEngine, supports, supportsFlag } from './lwe-features'

export const ALL_SCREENS: ScreenTarget = '*'

// shell-like: quotes anywhere in a token group whitespace and are dropped
export function parseCustomArgs(raw: string): string[] {
  const tokens: string[] = []
  let current = ''
  let inToken = false
  let quote: string | null = null

  for (const ch of raw) {
    if (quote) {
      if (ch === quote) quote = null
      else current += ch
    } else if (ch === '"' || ch === "'") {
      quote = ch
      inToken = true
    } else if (/\s/.test(ch)) {
      if (inToken) tokens.push(current)
      current = ''
      inToken = false
    } else {
      current += ch
      inToken = true
    }
  }
  if (inToken) tokens.push(current)
  return tokens
}

export function spanScreens(screens?: string[]): string[] | null {
  if (getDisplayMode() !== 'span' || !supports('span')) return null
  const used = screens ?? getActiveScreens()
  return used.length > 1 ? used : null
}

export interface LweSplitSlot {
  path: string
  scalingMode?: string
  zoom?: number
  offsetX?: number
  offsetY?: number
  alignment?: WallpaperAlignment
  cornerColor?: string
  imageAdjustments?: ImageAdjustments
}

export interface LweLaunchOptions {
  screen?: ScreenTarget
  span?: string[]
  split?: { layout: SplitLayout; slots: LweSplitSlot[] }
  fps?: number
  volume?: number
  disabledObjects?: string[]
  enabledObjects?: string[]
  disabledEffects?: string[]
  enabledEffects?: string[]
  propertyOverrides?: Record<string, string>
  xrayMode?: XrayMode
  scalingMode?: string
  zoom?: number
  offsetX?: number
  offsetY?: number
  alignment?: WallpaperAlignment
  clampMode?: ClampMode
  disableParallax?: boolean
  expandCanvas?: boolean
  repairAssets?: boolean
  cornerColor?: string
  imageAdjustments?: ImageAdjustments
  speed?: number
  videoSegments?: VideoSegment[]
  audioSensitivity?: Record<string, number>
  soundVolume?: Record<string, number>
  customArgs?: string
  engineFlags?: EngineFlags
  forceFresh?: boolean
}

const FALLBACK_WINDOW = '0x0x1920x1080'

function windowedGeometry(screen?: ScreenTarget): string {
  return getScreenGeometry(screen && screen !== ALL_SCREENS ? screen : undefined) ?? FALLBACK_WINDOW
}

export function getUnusedScreens(): string[] {
  return [...getDisabledScreens(), ...getMirroredScreens()]
}

export function getActiveScreens(): string[] {
  const all = getConnectedScreens()
  const off = new Set(getUnusedScreens())
  const active = all.filter((s) => !off.has(s))
  return active.length > 0 ? active : all
}

interface CaptureOptions {
  window: string
  screenshotPath: string
  delayFrames: number
}

interface LaunchArgsContext {
  options: LweLaunchOptions
  flags: EngineFlags
  capture?: CaptureOptions
}

interface FlagRule {
  name: string
  when?: (ctx: LaunchArgsContext) => boolean
  args: (ctx: LaunchArgsContext) => string[]
}

// 'free' came with the alignment values, an engine without them would refuse to start
export const supportedScaling = (mode: string): string => (mode === 'free' && !supports('alignment') ? 'center' : mode)

function offsetArgs(x: number | undefined, y: number | undefined): string[] {
  return x !== undefined || y !== undefined ? ['--offset', `${x ?? 0},${y ?? 0}`] : []
}

function windowArgs(geometry: string, ctx: LaunchArgsContext): string[] {
  const args = ['--window', geometry]
  // without it the engine's window is a normal one on top of everything
  if (!ctx.capture && ctx.options.engineFlags?.windowBackground && supports('windowBackground')) {
    args.push('--window-background')
  } else if (!ctx.capture && supports('windowNormal')) {
    // otherwise the window has no frame and stays above every other window
    args.push('--window-normal')
  }
  return args
}

function splitArgs(screen: string, split: NonNullable<LweLaunchOptions['split']>): string[] {
  const args: string[] = []
  // every option after a --screen-slot belongs to that slot
  for (const slot of split.slots) {
    args.push('--screen-slot', screen, '--bg', slot.path)
    if (slot.scalingMode) args.push('--scaling', supportedScaling(slot.scalingMode))
    if (slot.zoom !== undefined) args.push('--zoom', String(slot.zoom))
    args.push(...offsetArgs(slot.offsetX, slot.offsetY))
    if (supports('alignment')) args.push(...alignmentArgs(slot.alignment))
    if (slot.cornerColor) args.push('--corner-color', slot.cornerColor)
    if (supports('imageFilter')) args.push(...imageAdjustmentArgs(slot.imageAdjustments))
  }
  args.push('--split-layout', split.layout)
  return args
}

function screenTargetArgs(ctx: LaunchArgsContext): string[] {
  const { options, capture } = ctx
  const wantsWindow = !!(options.engineFlags?.windowed || options.engineFlags?.windowBackground)
  const windowGeometry = capture ? capture.window : wantsWindow ? windowedGeometry(options.screen) : null
  if (windowGeometry) return windowArgs(windowGeometry, ctx)
  if (options.split && options.screen && options.screen !== ALL_SCREENS) return splitArgs(options.screen, options.split)
  if (options.span && options.span.length > 1) return ['--screen-span', options.span.join(',')]
  if (options.screen && options.screen !== ALL_SCREENS) return ['--screen-root', options.screen]
  const screens = getActiveScreens()
  const span = spanScreens(screens)
  if (span) return ['--screen-span', span.join(',')]
  return screens.flatMap((s) => ['--screen-root', s])
}

function ledArgs(): string[] {
  const leds = getEngineLeds()
  if (!leds) return []
  const args = ['--leds-server', validLedServer(leds.server), '--leds-brightness', String(leds.brightness)]
  if (!leds.boost) args.push('--leds-no-boost')
  if (leds.reduceFps) args.push('--leds-reduce-fps')
  if (supports('ledsNoScene')) {
    if (!leds.scene) args.push('--leds-no-scene')
    if (!leds.video) args.push('--leds-no-video')
    if (leds.sourceMonitor.trim()) args.push('--leds-monitor', leds.sourceMonitor.trim())
  }
  if (supports('ledsDevices')) {
    for (const [name, mode] of Object.entries(leds.devices)) args.push(mode === 'off' ? '--leds-off-device' : '--leds-skip-device', name)
  }
  return args
}

function audioSensitivityArgs(perObject: Record<string, number> | undefined): string[] {
  const args: string[] = []
  // the engine prefers a specific id over "*", so both are always sent
  const defaultSensitivity = getDefaultAudioSensitivity()
  if (defaultSensitivity !== 1) args.push('--audio-sensitivity', `*=${defaultSensitivity}`)
  for (const [id, multiplier] of Object.entries(perObject ?? {})) {
    args.push('--audio-sensitivity', `${id}=${multiplier}`)
  }
  return args
}

const hasSegments = ({ options }: LaunchArgsContext): boolean => (options.videoSegments ?? []).length > 0

const LAUNCH_FLAGS: FlagRule[] = [
  {
    name: '--assets-dir',
    args: () => {
      const assetsDir = findWeAssetsDir()
      return assetsDir ? ['--assets-dir', assetsDir] : []
    }
  },
  // before any --screen-root, so they apply to every screen
  {
    name: '--image-filter',
    when: () => supports('imageFilter'),
    args: ({ options }) => imageAdjustmentArgs(options.imageAdjustments)
  },
  { name: '--screen-root', args: screenTargetArgs },
  { name: '--fps', when: ({ options }) => !!options.fps, args: ({ options }) => ['--fps', String(options.fps)] },
  {
    name: '--volume',
    when: ({ options }) => options.volume !== undefined,
    args: ({ options }) => ['--volume', String(options.volume)]
  },
  {
    name: '--audio-screen',
    args: () => {
      const audioScreen = getAudioScreen()
      return audioScreen ? ['--audio-screen', audioScreen] : []
    }
  },
  {
    name: '--ambient-volume',
    args: () => {
      const ambientVolume = getAmbientVolume()
      return ambientVolume !== null ? ['--ambient-volume', String(ambientVolume)] : []
    }
  },
  { name: '--leds-server', when: () => getEngineLeds() !== null && supports('ledsServer'), args: ledArgs },
  {
    name: '--fullscreen-pause-ignore-appid',
    when: () => supports('fullscreenPauseIgnore'),
    args: () => getFullscreenPauseIgnore().flatMap((id) => ['--fullscreen-pause-ignore-appid', id])
  },
  { name: '--render-debug', when: () => getDisablePuppetAnimation(), args: () => ['--render-debug', 'no-puppet-animation'] },
  {
    name: '--disable-animations',
    when: ({ flags }) => !!flags.disableAnimations && supports('disableAnimations'),
    args: () => ['--disable-animations']
  },
  {
    name: 'engine flags',
    args: ({ flags }) => filterSupportedArgs(engineFlagArgs(flags), supportsFlag)
  },
  { name: '--scaling', when: ({ options }) => !!options.scalingMode, args: ({ options }) => ['--scaling', supportedScaling(options.scalingMode!)] },
  { name: '--zoom', when: ({ options }) => options.zoom !== undefined, args: ({ options }) => ['--zoom', String(options.zoom)] },
  { name: '--offset', args: ({ options }) => offsetArgs(options.offsetX, options.offsetY) },
  {
    name: '--alignment-position',
    when: () => supports('alignment'),
    args: ({ options }) => alignmentArgs(options.alignment)
  },
  {
    name: '--clamp',
    when: ({ options }) => !!options.clampMode && options.clampMode !== 'border' && supports('clamp'),
    args: ({ options }) => ['--clamp', options.clampMode!]
  },
  { name: '--disable-parallax', when: ({ options }) => !!options.disableParallax, args: () => ['--disable-parallax'] },
  {
    name: '--expand-canvas',
    when: ({ options }) => !!options.expandCanvas && supports('expandCanvas'),
    args: () => ['--expand-canvas']
  },
  {
    name: '--repair-assets',
    when: ({ options }) => !!options.repairAssets && supports('repairAssets'),
    args: () => ['--repair-assets']
  },
  { name: '--corner-color', when: ({ options }) => !!options.cornerColor, args: ({ options }) => ['--corner-color', options.cornerColor!] },
  { name: '--speed', when: ({ options }) => options.speed !== undefined, args: ({ options }) => ['--speed', String(options.speed)] },
  {
    name: '--video-segments',
    when: (ctx) => hasSegments(ctx) && supports('videoSegments'),
    args: ({ options }) => ['--video-segments', formatVideoSegments(options.videoSegments!)]
  },
  {
    // fallback for engines without --video-segments
    name: '--video-start',
    when: ({ options }) => (options.videoSegments ?? []).length === 1 && !supports('videoSegments') && supports('videoStart'),
    args: ({ options }) => {
      const [segment] = options.videoSegments!
      return ['--video-start', String(segment.start), ...(segment.end !== undefined ? ['--video-end', String(segment.end)] : [])]
    }
  },
  {
    name: '--disable-object',
    when: ({ options }) => !!(options.disabledObjects?.length || options.enabledObjects?.length) && supports('objectList'),
    args: ({ options }) => [
      ...(options.disabledObjects ?? []).flatMap((id) => ['--disable-object', id]),
      ...(options.enabledObjects ?? []).flatMap((id) => ['--enable-object', id])
    ]
  },
  {
    name: '--disable-effect',
    when: ({ options }) => !!(options.disabledEffects?.length || options.enabledEffects?.length) && supports('effectList'),
    args: ({ options }) => [
      ...(options.disabledEffects ?? []).flatMap((id) => ['--disable-effect', id]),
      ...(options.enabledEffects ?? []).flatMap((id) => ['--enable-effect', id])
    ]
  },
  {
    name: '--set-property',
    args: ({ options }) => Object.entries(options.propertyOverrides ?? {}).flatMap(([name, value]) => ['--set-property', `${name}=${value}`])
  },
  {
    name: '--audio-sensitivity',
    when: () => supports('audioObjectList'),
    args: ({ options }) => audioSensitivityArgs(options.audioSensitivity)
  },
  {
    name: '--sound-volume',
    when: () => supports('soundVolume'),
    args: ({ options }) => Object.entries(options.soundVolume ?? {}).flatMap(([id, volume]) => ['--sound-volume', `${id}=${volume}`])
  },
  {
    name: 'custom arguments',
    when: ({ options }) => !!options.customArgs?.trim(),
    args: ({ options }) => parseCustomArgs(options.customArgs!)
  }
]

export function buildLweArgs(wallpaperPath: string, options: LweLaunchOptions, capture?: CaptureOptions): string[] {
  const ctx: LaunchArgsContext = { options, flags: flagsForEngine(options.engineFlags ?? {}), capture }
  const args: string[] = []
  for (const rule of LAUNCH_FLAGS) {
    if (!rule.when || rule.when(ctx)) args.push(...rule.args(ctx))
  }
  if (capture) {
    args.push('--screenshot', capture.screenshotPath, '--screenshot-delay', String(capture.delayFrames))
  }
  args.push(wallpaperPath)
  return args
}
