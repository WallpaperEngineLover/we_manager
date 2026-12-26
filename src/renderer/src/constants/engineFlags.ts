import type { EngineFlagPreset, EngineFlags, FullscreenPauseMode } from '@shared/types'
import type { MessageKey } from '@shared/i18n'
import type { GlobalOnlyFlag } from '@shared/engineFlags'
import { t } from '../i18n'
import { WE_TRANSITIONS } from '@shared/weTransitions'

type ChoiceFlag =
  | 'postProcessing'
  | 'volumetrics'
  | 'shadows'
  | 'ssao'
  | 'msaa'
  | 'ssaa'
  | 'hwdec'
  | 'webFrames'
  | 'frameLimiter'
  | 'jpegDecoder'
  | 'hrtf'
  | 'transition'
  | 'transitionDuration'
  | 'resolution'
  | 'renderScale'
  | 'batteryFps'
  | 'idlePause'
type BooleanFlag = Exclude<keyof EngineFlags, 'fullscreenPause' | GlobalOnlyFlag | ChoiceFlag>

export const BOOLEAN_FLAGS: { key: BooleanFlag; label: MessageKey; hint?: MessageKey; recommended?: boolean; advanced?: boolean }[] = [
  { key: 'disableParticles', label: 'flags.disableParticles.label', hint: 'flags.disableParticles.hint' },
  { key: 'disableAnimations', label: 'flags.disableAnimations.label', hint: 'flags.disableAnimations.hint' },
  { key: 'noDesktopIcons', advanced: true, label: 'flags.noDesktopIcons.label', hint: 'flags.noDesktopIcons.hint' },
  { key: 'disableMouse', label: 'flags.disableMouse.label', hint: 'flags.disableMouse.hint' },
  {
    key: 'pauseOnFocus',
    label: 'flags.pauseOnFocus.label',
    hint: 'flags.pauseOnFocus.hint'
  },
  {
    key: 'pauseOnMaximized',
    label: 'flags.pauseOnMaximized.label',
    hint: 'flags.pauseOnMaximized.hint'
  },
  { key: 'noAudioProcessing', label: 'flags.noAudioProcessing.label', hint: 'flags.noAudioProcessing.hint' },
  { key: 'automute', label: 'flags.automute.label' },
  { key: 'silent', label: 'flags.silent.label' },
  {
    key: 'hdr',
    label: 'flags.hdr.label',
    hint: 'flags.hdr.hint'
  },
  { key: 'pcss', advanced: true, label: 'flags.pcss.label', hint: 'flags.pcss.hint' },
  { key: 'noLockPause', advanced: true, label: 'flags.noLockPause.label', hint: 'flags.noLockPause.hint' },
  { key: 'effectBounds', label: 'flags.effectBounds.label', hint: 'flags.effectBounds.hint', recommended: true },
  { key: 'allowParallaxOverflow', advanced: true, label: 'flags.allowParallaxOverflow.label', hint: 'flags.allowParallaxOverflow.hint' },
  { key: 'noShaderCache', advanced: true, label: 'flags.noShaderCache.label', hint: 'flags.noShaderCache.hint' }
]

export const FULLSCREEN_PAUSE_OPTIONS: { value: FullscreenPauseMode; label: MessageKey }[] = [
  { value: 'default', label: 'flags.fullscreen.default' },
  { value: 'active-only', label: 'flags.fullscreen.activeOnly' },
  { value: 'off', label: 'flags.fullscreen.off' }
]

const LIGHTING_QUALITY = [
  { value: 'disabled', label: 'flags.opt.disabled' },
  { value: 'low', label: 'flags.opt.low' },
  { value: 'medium', label: 'flags.opt.medium' },
  { value: 'high', label: 'flags.opt.high' },
  { value: 'ultra', label: 'flags.opt.ultra' }
]

export const CHOICE_FLAGS: {
  key: ChoiceFlag
  label: MessageKey
  hint: MessageKey
  note?: MessageKey
  warning?: MessageKey
  wallpaperNote?: MessageKey
  advanced?: boolean
  fallback: string
  options: { value: string; label: string }[]
}[] = [
  {
    key: 'postProcessing',
    label: 'flags.postProcessing.label',
    hint: 'flags.postProcessing.hint',
    fallback: 'enabled',
    options: [
      { value: 'enabled', label: 'flags.opt.enabled' },
      { value: 'ultra', label: 'flags.opt.ultra' }
    ]
  },
  {
    key: 'volumetrics',
    advanced: true,
    label: 'flags.volumetrics.label',
    hint: 'flags.volumetrics.hint',
    fallback: 'medium',
    options: LIGHTING_QUALITY
  },
  {
    key: 'shadows',
    advanced: true,
    label: 'flags.shadows.label',
    hint: 'flags.shadows.hint',
    fallback: 'medium',
    options: LIGHTING_QUALITY
  },
  {
    key: 'ssao',
    advanced: true,
    label: 'flags.ssao.label',
    hint: 'flags.ssao.hint',
    fallback: 'disabled',
    options: LIGHTING_QUALITY
  },
  {
    key: 'msaa',
    label: 'flags.msaa.label',
    hint: 'flags.msaa.hint',
    fallback: 'none',
    options: [
      { value: 'none', label: 'flags.opt.none' },
      { value: 'x2', label: '2x' },
      { value: 'x4', label: '4x' },
      { value: 'x8', label: '8x' }
    ]
  },
  {
    key: 'ssaa',
    advanced: true,
    label: 'flags.ssaa.label',
    hint: 'flags.ssaa.hint',
    warning: 'flags.ssaa.warning',
    wallpaperNote: 'flags.ssaa.wallpaperNote',
    fallback: 'none',
    options: [
      { value: 'none', label: 'flags.opt.none' },
      { value: 'x2', label: '2x' },
      { value: 'x3', label: '3x' },
      { value: 'x4', label: '4x' }
    ]
  },
  {
    key: 'hwdec',
    advanced: true,
    label: 'flags.hwdec.label',
    hint: 'flags.hwdec.hint',
    note: 'flags.hwdec.note',
    fallback: 'auto',
    options: [
      { value: 'auto', label: 'flags.opt.auto' },
      { value: 'no', label: 'flags.opt.no' },
      { value: 'vaapi', label: 'VA-API' },
      { value: 'vaapi-copy', label: 'flags.opt.vaapiCopy' },
      { value: 'nvdec', label: 'NVDEC' },
      { value: 'nvdec-copy', label: 'flags.opt.nvdecCopy' },
      { value: 'vulkan', label: 'Vulkan' }
    ]
  },
  {
    key: 'webFrames',
    advanced: true,
    label: 'flags.webFrames.label',
    hint: 'flags.webFrames.hint',
    note: 'flags.webFrames.note',
    fallback: 'auto',
    options: [
      { value: 'auto', label: 'flags.opt.auto' },
      { value: 'dmabuf', label: 'flags.opt.webFramesDmabuf' },
      { value: 'shm', label: 'flags.opt.webFramesShm' }
    ]
  },
  {
    key: 'frameLimiter',
    advanced: true,
    label: 'flags.frameLimiter.label',
    hint: 'flags.frameLimiter.hint',
    fallback: 'budget',
    options: [
      { value: 'budget', label: 'flags.opt.frameLimiterBudget' },
      { value: 'fixed', label: 'flags.opt.frameLimiterFixed' }
    ]
  },
  {
    key: 'jpegDecoder',
    advanced: true,
    label: 'flags.jpegDecoder.label',
    hint: 'flags.jpegDecoder.hint',
    fallback: 'original',
    options: [
      { value: 'original', label: 'flags.opt.jpegDecoderOriginal' },
      { value: 'fast', label: 'flags.opt.jpegDecoderFast' }
    ]
  },
  {
    key: 'hrtf',
    advanced: true,
    label: 'flags.hrtf.label',
    hint: 'flags.hrtf.hint',
    note: 'flags.hrtf.note',
    fallback: 'auto',
    options: [
      { value: 'auto', label: 'flags.opt.auto' },
      { value: 'on', label: 'flags.opt.alwaysOn' },
      { value: 'off', label: 'flags.opt.disabled' }
    ]
  },
  {
    key: 'transition',
    label: 'flags.transition.label',
    hint: 'flags.transition.hint',
    note: 'flags.transition.note',
    fallback: 'none',
    options: [
      { value: 'none', label: 'flags.opt.none' },
      { value: 'fade', label: 'flags.opt.transitionFade' },
      { value: 'slide-left', label: 'flags.opt.transitionSlideLeft' },
      { value: 'slide-right', label: 'flags.opt.transitionSlideRight' },
      { value: 'wipe-left', label: 'flags.opt.transitionWipeLeft' },
      { value: 'wipe-right', label: 'flags.opt.transitionWipeRight' },
      { value: 'zoom', label: 'flags.opt.transitionZoom' },
      { value: 'we-random', label: 'flags.opt.transitionWeRandom' },
      ...WE_TRANSITIONS.map((entry) => ({ value: `we-${entry.name}`, label: `Wallpaper Engine: ${entry.label}` }))
    ]
  },
  {
    key: 'transitionDuration',
    label: 'flags.transitionDuration.label',
    hint: 'flags.transitionDuration.hint',
    fallback: '600',
    options: [
      { value: '300', label: '0.3 s' },
      { value: '600', label: '0.6 s' },
      { value: '1000', label: '1 s' },
      { value: '1500', label: '1.5 s' },
      { value: '2500', label: '2.5 s' }
    ]
  },
  {
    key: 'resolution',
    label: 'flags.resolution.label',
    hint: 'flags.resolution.hint',
    fallback: 'full',
    options: [
      { value: 'full', label: 'flags.opt.resolutionFull' },
      { value: 'half', label: 'flags.opt.resolutionHalf' },
      { value: 'quarter', label: 'flags.opt.resolutionQuarter' }
    ]
  },
  {
    key: 'renderScale',
    advanced: true,
    label: 'flags.renderScale.label',
    hint: 'flags.renderScale.hint',
    fallback: '1',
    options: [
      { value: '1', label: 'flags.opt.resolutionFull' },
      { value: '0.75', label: '75 %' },
      { value: '0.5', label: '50 %' },
      { value: '0.33', label: '33 %' },
      { value: '0.25', label: '25 %' }
    ]
  },
  {
    key: 'batteryFps',
    label: 'flags.batteryFps.label',
    hint: 'flags.batteryFps.hint',
    fallback: 'off',
    options: [
      { value: 'off', label: 'flags.batteryFps.same' },
      { value: '30', label: '30 FPS' },
      { value: '20', label: '20 FPS' },
      { value: '15', label: '15 FPS' },
      { value: '10', label: '10 FPS' },
      { value: 'pause', label: 'flags.opt.pause' }
    ]
  },
  {
    key: 'idlePause',
    label: 'flags.idlePause.label',
    hint: 'flags.idlePause.hint',
    fallback: 'off',
    options: [
      { value: 'off', label: 'flags.opt.disabled' },
      { value: '1', label: 'flags.opt.minutes1' },
      { value: '5', label: 'flags.opt.minutes5' },
      { value: '10', label: 'flags.opt.minutes10' },
      { value: '15', label: 'flags.opt.minutes15' },
      { value: '30', label: 'flags.opt.minutes30' }
    ]
  }
]

export function isChanged(value: string | undefined, fallback: string): boolean {
  return value !== undefined && value !== fallback
}

export function optionLabel(label: string): string {
  return label.startsWith('flags.') ? t(label as MessageKey) : label
}

const BUILT_IN_PRESET_NAMES: Record<string, MessageKey> = {
  'builtin-battery': 'presets.battery',
  'builtin-quality': 'presets.quality',
  'builtin-steam-deck': 'presets.steamDeck'
}

export function presetName(preset: EngineFlagPreset): string {
  const key = preset.builtIn ? BUILT_IN_PRESET_NAMES[preset.id] : undefined
  return key ? t(key) : preset.name
}
