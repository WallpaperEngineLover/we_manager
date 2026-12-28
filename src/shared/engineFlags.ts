import type { EngineFlagPreset, EngineFlags, WallpaperEngineFlags } from './types'
import { isWeTransition } from './weTransitions'

// applied over the settings there are, so each one also has to undo what another one of them turns on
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
      postProcessing: 'enabled',
      volumetrics: 'disabled',
      shadows: 'disabled',
      ssao: 'disabled',
      pcss: false,
      msaa: 'none',
      ssaa: 'none'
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
      msaa: 'x8',
      batteryFps: 'off',
      idlePause: 'off'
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
      ssao: 'disabled',
      pcss: false,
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
    flags: { fullscreenPause: 'off', pauseOnFocus: false, pauseOnMaximized: false, batteryFps: 'off', idlePause: 'off' }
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

export const ENGINE_CHOICE_DEFAULTS = {
  postProcessing: 'enabled',
  volumetrics: 'medium',
  shadows: 'medium',
  ssao: 'disabled',
  msaa: 'none',
  ssaa: 'none',
  hwdec: 'auto',
  webFrames: 'auto',
  frameLimiter: 'budget',
  jpegDecoder: 'original',
  hrtf: 'auto',
  audioInput: 'default',
  resolution: 'full',
  renderScale: '1',
  idlePause: 'off',
  transition: 'none',
  transitionDuration: '600',
  batteryFps: 'off'
} as const satisfies Partial<Record<keyof EngineFlags, string>>

export type ChoiceKey = keyof typeof ENGINE_CHOICE_DEFAULTS

const switchOn = (key: SwitchKey, arg: string): ArgRule => (flags) => (flags[key] ? [arg] : [])

export function isChosen(key: ChoiceKey, value: string | undefined): value is string {
  return !!value && value !== ENGINE_CHOICE_DEFAULTS[key]
}

// the engine's defaults are left out so they don't count as a different launch
const choice = (key: ChoiceKey, arg: string): ArgRule => (flags) => {
  const value: string | undefined = flags[key]
  return isChosen(key, value) ? [arg, value] : []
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
  choice('postProcessing', '--post-processing'),
  choice('volumetrics', '--volumetrics'),
  choice('shadows', '--shadows'),
  choice('ssao', '--ssao'),
  switchOn('pcss', '--pcss'),
  choice('msaa', '--msaa'),
  choice('ssaa', '--ssaa'),
  choice('hwdec', '--hwdec'),
  choice('webFrames', '--web-frames'),
  choice('frameLimiter', '--frame-limiter'),
  choice('jpegDecoder', '--jpeg-decoder'),
  choice('hrtf', '--hrtf'),
  choice('audioInput', '--audio-input'),
  (f) => (f.audioInputVolume !== undefined && f.audioInputVolume !== 50 ? ['--audio-input-volume', String(f.audioInputVolume)] : []),
  (f) => (f.audioInputThreshold ? ['--audio-input-threshold', String(f.audioInputThreshold)] : []),
  (f) => {
    if (!isChosen('transition', f.transition)) return []
    return ['--transition', f.transition, ...(isChosen('transitionDuration', f.transitionDuration) ? ['--transition-duration', f.transitionDuration] : [])]
  },
  choice('resolution', '--resolution'),
  choice('renderScale', '--render-scale'),
  switchOn('noLockPause', '--no-lock-pause'),
  switchOn('allowParallaxOverflow', '--allow-parallax-overflow'),
  switchOn('noShaderCache', '--no-shader-cache'),
  switchOn('effectBounds', '--effect-bounds'),
  (f) => {
    if (f.batteryFps === 'pause') return ['--pause-on-battery']
    return isChosen('batteryFps', f.batteryFps) ? ['--fps-battery', f.batteryFps] : []
  },
  choice('idlePause', '--idle-pause'),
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
