import { rangeLength } from './videoTrim'
import { clamp } from './math'

export type HevcEncoder = 'libx265' | 'hevc_nvenc' | 'hevc_qsv' | 'hevc_amf' | 'hevc_vaapi'

export const ENCODER_RANKING: HevcEncoder[] = ['hevc_nvenc', 'hevc_qsv', 'hevc_amf', 'hevc_vaapi', 'libx265']

export const CRF_MIN = 22
export const CRF_MAX = 31
export const CRF_DEFAULT = 26

export function clampCrf(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return CRF_DEFAULT
  return clamp(Math.round(value), CRF_MIN, CRF_MAX)
}

export interface VideoInfo {
  codec: string
  width: number
  height: number
  fps: number
  duration: number
  size: number
  bitDepth: number
  hasAudio: boolean
}

export const ENCODER_LABELS: Record<HevcEncoder, string> = {
  libx265: 'libx265 (CPU)',
  hevc_nvenc: 'NVENC (NVIDIA)',
  hevc_qsv: 'Quick Sync (Intel)',
  hevc_amf: 'AMF (AMD)',
  hevc_vaapi: 'VAAPI (GPU)'
}

export interface EncoderOption {
  encoder: HevcEncoder
  source: 'system' | 'downloaded'
  device?: string
  /** decode on the GPU too, set once a trial encode showed it draws the right picture */
  hwDecode?: boolean
}

export interface VideoToolsStatus {
  encoders: EncoderOption[]
  /** in ffmpeg and running, but drawing a wrong picture, so not offered */
  wrong: EncoderOption[]
  downloaded: boolean
  canDownload: boolean
}

export interface ScreenSize {
  name: string
  width: number
  height: number
}

export interface VideoProbe {
  info: VideoInfo
  screens: ScreenSize[]
  trim: CutRange[]
  previewUrl: string | null
}

export interface CutRange {
  start: number
  end: number
}

export type ScaleMode = 'fit' | 'fill'

export interface OptimizeOptions {
  encoder: HevcEncoder | 'auto'
  /** libx265's CRF (22 to 31, lower is sharper and larger), the GPU encoders get the equivalent constant quality */
  crf?: number
  force?: boolean
  scale?: { width: number; height: number; mode: ScaleMode }
  fps?: number
  /** the part that is kept; `more` are further parts joined after it in order, the gaps between them are cut out */
  cut?: { start: number; end: number; copy?: boolean; more?: CutRange[] }
  removeAudio?: boolean
  /** with removeAudio and nothing else that needs an encode: keep the video stream as it is, whatever its codec */
  copyVideo?: boolean
}

/** a job that only copies streams (no encoder, no trial): a fast cut, or the audio taken off a video that stays as it is */
export function streamCopyOnly(info: { codec: string }, options: OptimizeOptions): boolean {
  if (options.scale || options.fps) return false
  if (options.cut) return !!options.cut.copy
  return !!options.removeAudio && !options.force && (isHevc(info.codec) || !!options.copyVideo)
}

export function cutRanges(cut: { start: number; end: number; more?: CutRange[] }): CutRange[] {
  return [{ start: cut.start, end: cut.end }, ...(cut.more ?? [])]
}

/** ranges to keep must lie inside the video, be longer than nothing and follow each other without overlapping */
export function cutRangesProblem(ranges: CutRange[], duration: number): 'range' | 'order' | null {
  if (ranges.length === 0) return 'range'
  for (const r of ranges) {
    if (!(Number.isFinite(r.start) && Number.isFinite(r.end) && r.start >= 0 && r.end > r.start && r.start < duration)) return 'range'
  }
  for (let i = 1; i < ranges.length; i++) {
    if (ranges[i].start < ranges[i - 1].end) return 'order'
  }
  return null
}

/** where in the source the cut result's time `at` comes from */
export function sourceTimeAt(cut: { start: number; end: number; more?: CutRange[] } | undefined, at: number, duration: number): number {
  if (!cut) return at
  let left = at
  const ranges = cutRanges(cut)
  for (const r of ranges) {
    const length = rangeLength(r, duration)
    if (left < length) return r.start + left
    left -= length
  }
  const last = ranges[ranges.length - 1]
  return Math.min(last.end, duration)
}

export interface OptimizeResult {
  originalSize: number
  newSize: number
  encoder?: HevcEncoder
  skipped: HevcEncoder[]
}

export interface OptimizeProgress {
  itemId: string
  stage: 'downloading' | 'unpacking' | 'encoding' | 'done' | 'error'
  percentage: number
  message?: string
}

export function isHevc(codec: string): boolean {
  return codec === 'hevc' || codec === 'h265'
}

export function isH264(codec: string | undefined): boolean {
  return codec === 'h264' || codec === 'avc'
}

function even(n: number): number {
  return Math.max(2, Math.floor(n / 2) * 2)
}

/**
 * Size of the output, null when the source is not larger than the target (never upscales).
 * 'fit' keeps the whole picture inside the box, 'fill' covers the box and crops the overhang,
 * so the result has exactly the box's aspect ratio (rounded to even numbers).
 */
export function targetSize(
  src: { width: number; height: number },
  box: { width: number; height: number },
  mode: ScaleMode
): { width: number; height: number } | null {
  if (!(src.width > 0 && src.height > 0 && box.width > 0 && box.height > 0)) return null
  if (mode === 'fit') {
    const factor = Math.min(box.width / src.width, box.height / src.height)
    if (factor >= 1) return null
    return { width: even(src.width * factor), height: even(src.height * factor) }
  }
  const factor = Math.max(box.width / src.width, box.height / src.height)
  if (factor >= 1) return null
  return { width: even(box.width), height: even(box.height) }
}

export function scaleFilter(
  src: { width: number; height: number },
  box: { width: number; height: number },
  mode: ScaleMode
): string | null {
  const size = targetSize(src, box, mode)
  if (!size) return null
  if (mode === 'fit') return `scale=${size.width}:${size.height}:flags=lanczos`
  return `scale=${size.width}:${size.height}:force_original_aspect_ratio=increase:flags=lanczos,crop=${size.width}:${size.height}`
}

export const FPS_TARGETS = [60, 30, 24, 15]
export const FPS_MAX = 240

export function normalizeFps(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= FPS_MAX ? value : 0
}

/** the video's rate may be fractional (29.97), so a cap only counts when it is clearly lower */
export function fpsFilter(info: { fps: number }, fps: number | undefined): string | null {
  if (!fps || !(fps > 0) || !(info.fps > fps + 0.5)) return null
  return `fps=${fps}`
}

export interface FrameColor {
  y: number
  u: number
  v: number
}

/** average Y, U and V of one frame from ffmpeg's `signalstats,metadata=print` output */
export function parseFrameColor(output: string): FrameColor | null {
  const grab = (key: string): number => {
    const m = new RegExp(`lavfi\\.signalstats\\.${key}AVG=([0-9.]+)`).exec(output)
    return m ? Number(m[1]) : NaN
  }
  const color = { y: grab('Y'), u: grab('U'), v: grab('V') }
  return Number.isFinite(color.y) && Number.isFinite(color.u) && Number.isFinite(color.v) ? color : null
}

/** A hardware encoder that writes a green or otherwise wrong picture still exits cleanly, so the result is compared with the source */
export function colorsMatch(a: FrameColor, b: FrameColor, tolerance = 40): boolean {
  return Math.abs(a.y - b.y) <= tolerance && Math.abs(a.u - b.u) <= tolerance && Math.abs(a.v - b.v) <= tolerance
}

export type ScaleTarget = 'none' | '4k' | '1440p' | '1080p' | '720p'

/** the largest size a "downscale to" default can name, nothing here is ever bigger than 4K */
export const SCALE_TARGETS: Record<Exclude<ScaleTarget, 'none'>, { width: number; height: number; label: string }> = {
  '4k': { width: 3840, height: 2160, label: '4K' },
  '1440p': { width: 2560, height: 1440, label: '1440p' },
  '1080p': { width: 1920, height: 1080, label: '1080p' },
  '720p': { width: 1280, height: 720, label: '720p' }
}

export type TrimMode = 'never' | 'ask' | 'auto'

export const TRIM_MODES: TrimMode[] = ['never', 'ask', 'auto']

export interface QuickTrim {
  id: string
  title: string
  start: number
  end: number
}

export interface VideoToolSettings {
  backupOriginal: boolean
  encoder: HevcEncoder | 'auto'
  crf: number
  scaleTo: ScaleTarget
  scaleMode: ScaleMode
  maxFps: number
  trimMode: TrimMode
  removeAudio: boolean
}

export const DEFAULT_VIDEO_SETTINGS: VideoToolSettings = {
  backupOriginal: true,
  encoder: 'auto',
  crf: CRF_DEFAULT,
  scaleTo: 'none',
  scaleMode: 'fit',
  maxFps: 0,
  trimMode: 'ask',
  removeAudio: false
}

export function normalizeVideoSettings(raw: unknown): VideoToolSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof VideoToolSettings, unknown>>
  const encoders: (HevcEncoder | 'auto')[] = ['auto', ...ENCODER_RANKING]
  return {
    backupOriginal: typeof r.backupOriginal === 'boolean' ? r.backupOriginal : DEFAULT_VIDEO_SETTINGS.backupOriginal,
    encoder: encoders.includes(r.encoder as HevcEncoder | 'auto') ? (r.encoder as HevcEncoder | 'auto') : 'auto',
    crf: clampCrf(typeof r.crf === 'number' ? r.crf : undefined),
    scaleTo: typeof r.scaleTo === 'string' && (r.scaleTo === 'none' || Object.hasOwn(SCALE_TARGETS, r.scaleTo)) ? (r.scaleTo as ScaleTarget) : 'none',
    scaleMode: r.scaleMode === 'fill' ? 'fill' : 'fit',
    maxFps: normalizeFps(r.maxFps),
    trimMode: TRIM_MODES.includes(r.trimMode as TrimMode) ? (r.trimMode as TrimMode) : DEFAULT_VIDEO_SETTINGS.trimMode,
    removeAudio: typeof r.removeAudio === 'boolean' ? r.removeAudio : DEFAULT_VIDEO_SETTINGS.removeAudio
  }
}

 type QuickPlan =
  | { options: OptimizeOptions }
  | { skip: 'hevc' }
  | { skip: 'hevcSize'; size: string }

export function planQuickOptimize(
  info: VideoInfo,
  settings: VideoToolSettings,
  cut?: { start: number; end: number } | null
): QuickPlan {
  const target = settings.scaleTo === 'none' ? null : SCALE_TARGETS[settings.scaleTo]
  const box = target ? { width: target.width, height: target.height } : null
  const smaller = box ? targetSize(info, box, settings.scaleMode) : null
  const options: OptimizeOptions = { encoder: settings.encoder, crf: settings.crf }
  if (smaller && box) options.scale = { ...box, mode: settings.scaleMode }
  if (fpsFilter(info, settings.maxFps)) options.fps = settings.maxFps
  if (cut) options.cut = { start: cut.start, end: cut.end }
  const dropAudio = settings.removeAudio && info.hasAudio
  if (dropAudio) options.removeAudio = true
  if (isHevc(info.codec) && !options.scale && !options.cut && !options.fps && !dropAudio) {
    return target ? { skip: 'hevcSize', size: target.label } : { skip: 'hevc' }
  }
  return { options }
}

export interface QuickLine {
  id: string
  title: string
  kind: 'skipped' | 'failed'
  text: string
}

export interface QuickReport {
  lines: QuickLine[]
  optimized: number
  /** how much smaller the results are than the originals, also when the originals are kept */
  savedBytes: number
  originalsKept: boolean
}

export interface QuickProgress {
  done: number
  total: number
  id: string
  title: string
}

export * from './video-ffmpeg-args'
