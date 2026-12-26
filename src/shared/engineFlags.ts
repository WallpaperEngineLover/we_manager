import type { EngineFlagPreset, EngineFlags, WallpaperEngineFlags } from './types'
import { isWeTransition } from './weTransitions'

export const BUILT_IN_PRESETS: EngineFlagPreset[] = [
  {
    id: 'builtin-battery',
    name: 'Battery saver',
    builtIn: true,
    fps: 30,
    flags: {
      disableParticles: true,
      disableMouse: true,
      noAudioProcessing: true,
      fullscreenPause: 'default',
      automute: true,
      volumetrics: 'disabled',
      shadows: 'disabled'
    }
  },
  {
    id: 'builtin-quality',
    name: 'Full quality',
    builtIn: true,
    fps: null,
    flags: {
      disableParticles: false,
      disableMouse: false,
      disableAnimations: false,
      noAudioProcessing: false,
      fullscreenPause: 'default',
      automute: false,
      silent: false,
      postProcessing: 'ultra',
      volumetrics: 'ultra',
      shadows: 'ultra',
      ssao: 'ultra',
      pcss: true,
      msaa: 'x8'
    }
  },
  {
    id: 'builtin-steam-deck',
    name: 'Steam Deck',
    builtIn: true,
    fps: 30,
    flags: {
      noAudioProcessing: true,
      fullscreenPause: 'default',
      postProcessing: 'enabled',
      volumetrics: 'low',
      shadows: 'low',
      msaa: 'none',
      ssaa: 'none',
      batteryFps: '15',
      idlePause: '5'
    }
  },
  {
    id: 'builtin-always-on',
    name: 'Never pause',
    builtIn: true,
    flags: { fullscreenPause: 'off' }
  }
]

export const GLOBAL_ONLY_FLAGS = [
  'audioInput',
  'audioInputVolume',
  'audioInputThreshold',
  'windowed',
  'windowBackground',
  'kdeBackgroundLayer'
] as const satisfies readonly (keyof EngineFlags)[]

export type GlobalOnlyFlag = (typeof GLOBAL_ONLY_FLAGS)[number]

export function globalOnlyFlags(flags: EngineFlags): Pick<EngineFlags, GlobalOnlyFlag> {
  return Object.fromEntries(GLOBAL_ONLY_FLAGS.filter((key) => flags[key] !== undefined).map((key) => [key, flags[key]]))
}

export function withoutGlobalOnlyFlags(flags: EngineFlags): WallpaperEngineFlags {
  const rest = { ...flags }
  for (const key of GLOBAL_ONLY_FLAGS) delete rest[key]
  return rest
}

export function normalizeWallpaperFlags(flags: EngineFlags): WallpaperEngineFlags | undefined {
  const rest = withoutGlobalOnlyFlags(flags)
  return Object.values(rest).some((value) => value !== undefined) ? rest : undefined
}

export function resolveEngineFlags(global: EngineFlags, wallpaper?: EngineFlags): EngineFlags {
  const resolved: EngineFlags = { ...global }
  for (const [key, value] of Object.entries(wallpaper ? withoutGlobalOnlyFlags(wallpaper) : {})) {
    if (value !== undefined) (resolved as Record<string, unknown>)[key] = value
  }
  return resolved
}

type ArgRule = (flags: EngineFlags) => string[]
type SwitchKey = { [K in keyof EngineFlags]-?: NonNullable<EngineFlags[K]> extends boolean ? K : never }[keyof EngineFlags]
type ChoiceKey = { [K in keyof EngineFlags]-?: NonNullable<EngineFlags[K]> extends string ? K : never }[keyof EngineFlags]

const switchOn = (key: SwitchKey, arg: string): ArgRule => (flags) => (flags[key] ? [arg] : [])

// the engine's defaults are left out so they don't count as a different launch
const choice = (key: ChoiceKey, arg: string, engineDefault: string): ArgRule => (flags) => {
  const value = flags[key] as string | undefined
  return value && value !== engineDefault ? [arg, value] : []
}

const ARG_RULES: ArgRule[] = [
  switchOn('disableParticles', '--disable-particles'),
  switchOn('disableMouse', '--disable-mouse'),
  switchOn('noDesktopIcons', '--no-desktop-icons'),
  switchOn('noAudioProcessing', '--no-audio-processing'),
  (f) => (f.fullscreenPause === 'off' ? ['--no-fullscreen-pause'] : []),
  (f) => (f.fullscreenPause === 'active-only' ? ['--fullscreen-pause-only-active'] : []),
  switchOn('pauseOnFocus', '--pause-on-focus'),
  switchOn('pauseOnMaximized', '--pause-on-maximized'),
  switchOn('automute', '--automute'),
  switchOn('silent', '--silent'),
  switchOn('hdr', '--hdr'),
  choice('postProcessing', '--post-processing', 'enabled'),
  choice('volumetrics', '--volumetrics', 'medium'),
  choice('shadows', '--shadows', 'medium'),
  choice('ssao', '--ssao', 'disabled'),
  switchOn('pcss', '--pcss'),
  choice('msaa', '--msaa', 'none'),
  choice('ssaa', '--ssaa', 'none'),
  choice('hwdec', '--hwdec', 'auto'),
  choice('webFrames', '--web-frames', 'auto'),
  choice('frameLimiter', '--frame-limiter', 'budget'),
  choice('jpegDecoder', '--jpeg-decoder', 'original'),
  choice('hrtf', '--hrtf', 'auto'),
  choice('audioInput', '--audio-input', 'default'),
  (f) => (f.audioInputVolume !== undefined && f.audioInputVolume !== 50 ? ['--audio-input-volume', String(f.audioInputVolume)] : []),
  (f) => (f.audioInputThreshold ? ['--audio-input-threshold', String(f.audioInputThreshold)] : []),
  (f) => {
    if (!f.transition || f.transition === 'none') return []
    const withDuration = f.transitionDuration && f.transitionDuration !== '600'
    return ['--transition', f.transition, ...(withDuration ? ['--transition-duration', f.transitionDuration!] : [])]
  },
  choice('resolution', '--resolution', 'full'),
  choice('renderScale', '--render-scale', '1'),
  switchOn('noLockPause', '--no-lock-pause'),
  switchOn('allowParallaxOverflow', '--allow-parallax-overflow'),
  switchOn('noShaderCache', '--no-shader-cache'),
  switchOn('effectBounds', '--effect-bounds'),
  (f) => {
    if (f.batteryFps === 'pause') return ['--pause-on-battery']
    return f.batteryFps && f.batteryFps !== 'off' ? ['--fps-battery', f.batteryFps] : []
  },
  choice('idlePause', '--idle-pause', 'off'),
  (f) => (f.kdeBackgroundLayer ? ['--layer', 'background'] : [])
]

export function engineFlagArgs(flags: EngineFlags): string[] {
  return ARG_RULES.flatMap((rule) => rule(flags))
}

export function withSupportedTransition(flags: EngineFlags, weTransitionsSupported: boolean): EngineFlags {
  if (weTransitionsSupported || !isWeTransition(flags.transition)) return flags
  return { ...flags, transition: 'fade' }
}

export function filterSupportedArgs(args: string[], supports: (flag: string) => boolean): string[] {
  const kept: string[] = []
  let keep = false
  for (const arg of args) {
    if (arg.startsWith('--')) keep = supports(arg)
    if (keep) kept.push(arg)
  }
  return kept
}

export function hasEngineFlags(flags: EngineFlags | undefined): boolean {
  return !!flags && normalizeWallpaperFlags(flags) !== undefined
}
