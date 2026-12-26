import { spawn } from 'child_process'
import * as fs from 'fs'
import * as path from 'path'
import { type BrowserWindow } from 'electron'
import { clamp } from '@shared/math'
import {
  ENCODER_RANKING,
  buildFfmpegArgs,
  fpsFilter,
  isHevc,
  outputDuration,
  colorsMatch,
  ENCODER_LABELS,
  type FrameColor,
  outputExtension,
  parseProgressSeconds,
  pickEncoder,
  scaleFilter,
  streamCopyOnly,
  cutRanges,
  cutRangesProblem,
  sourceTimeAt,
  type EncoderOption,
  type HevcEncoder,
  type OptimizeOptions,
  type OptimizeProgress,
  type OptimizeResult,
  type VideoInfo
} from '@shared/video-tools'
import { fsyncPath } from '../utils/fsync'
import { getWallpapersInUse } from './display.service'
import { getVideoToolSettings } from './config.service'
import { t } from '../i18n'
import { frameColor, hasSource, renderDevices, run, scratchDir, command } from './video-ffmpeg'
import { PICTURE_FAILURES_TO_BAN, badEncoders, badKey, getVideoToolsStatus, pictureFailures } from './video-encoders'
import { type Job, OptimizeError, optimizeBusy, progressSender, state } from './video-job-state'
import { probeFile, requireVideo } from './video-probe'

function tempNameFor(file: string, ext: string): string {
  const parsed = path.parse(file)
  return path.join(parsed.dir, `.${parsed.name}.optimizing${ext}`)
}

function freeFinalName(file: string, ext: string): string {
  const parsed = path.parse(file)
  const plain = path.join(parsed.dir, parsed.name + ext)
  // the same name as the video is the video itself, anything else already there is somebody else's file
  if (plain.toLowerCase() === file.toLowerCase() || !fs.existsSync(plain)) return plain
  for (let n = 2; ; n++) {
    const candidate = path.join(parsed.dir, `${parsed.name} (${n})${ext}`)
    if (!fs.existsSync(candidate)) return candidate
  }
}

export function validateOptions(info: VideoInfo, options: OptimizeOptions): void {
  const { scale, cut, fps } = options
  if (scale && !scaleFilter(info, scale, scale.mode)) throw new OptimizeError('skip', t('optimize.errScale'))
  if (fps !== undefined && !fpsFilter(info, fps)) throw new OptimizeError('skip', t('optimize.errFps'))
  if (cut) {
    const problem = cutRangesProblem(cutRanges(cut), info.duration)
    if (problem === 'range') throw new Error(t('optimize.errCut'))
    if (problem === 'order') throw new Error(t('optimize.errCutOrder'))
    if (cut.more?.length && cut.copy) throw new Error(t('optimize.errCut'))
  }
  if (options.removeAudio && !info.hasAudio) throw new OptimizeError('skip', t('optimize.errNoAudio'))
  if (options.copyVideo && !options.removeAudio) throw new OptimizeError('skip', t('optimize.errNothing'))
  if (!scale && !cut && !fps && !options.force && !options.removeAudio && isHevc(info.codec)) {
    throw new OptimizeError('skip', t('optimize.errNothing'))
  }
}

/** encodes a couple of seconds with one setup, null when the picture matches the source */
async function trialProblem(
  current: Job,
  setup: EncoderOption,
  source: string,
  trial: string,
  info: VideoInfo,
  options: OptimizeOptions
): Promise<string | null> {
  const start = options.cut?.start ?? 0
  const length = clamp(info.duration - start, 0.5, 2)
  const scaled = options.scale ? scaleFilter(info, options.scale, options.scale.mode) : null
  try {
    const args = buildFfmpegArgs({
      source,
      dest: trial,
      info,
      options: { ...options, cut: { start, end: start + length } },
      encoder: setup.encoder,
      vaapiDevice: setup.device,
      hwDecode: setup.hwDecode
    })
    await run(setup.source, 'ffmpeg', args, 120_000, current)
    const at = Math.min(0.3, length / 2)
    const [want, got] = await Promise.all([
      frameColor(setup.source, ['-i', source], start + at, scaled ? [scaled] : [], current),
      frameColor(setup.source, ['-i', trial], at, [], current)
    ])
    if (want && got && colorsMatch(want, got)) return null
    return `trial failed at ${info.width}x${info.height}, ${describeColors(want, got)}`
  } catch (err) {
    return (err as Error).message.split('\n')[0]
  } finally {
    await fs.promises.rm(trial, { force: true })
  }
}

/**
 * The start-up test only uses a small test picture, but some hardware encoders go wrong only at the video's own size.
 * A couple of seconds of the real video are encoded and compared with the source before the whole job commits to an encoder.
 */
async function trialPasses(
  current: Job,
  candidate: EncoderOption,
  file: string,
  info: VideoInfo,
  options: OptimizeOptions,
  failures: string[]
): Promise<EncoderOption | null> {
  const trial = path.join(await scratchDir(), `trial-${process.pid}.mkv`)
  const devices: (string | undefined)[] =
    candidate.encoder === 'hevc_vaapi'
      ? [candidate.device, ...renderDevices().filter((d) => d !== candidate.device)]
      : [undefined]
  // the GPU decoder first, software decoding when that fails or draws a wrong picture
  const setups = devices.flatMap((device) => [true, false].map((hwDecode) => ({ ...candidate, device, hwDecode })))
  for (const setup of setups) {
    if (current.cancelled) break
    const why = await trialProblem(current, setup, file, trial, info, options)
    if (why === null) return setup
    const label = `${setup.device ?? setup.encoder}${setup.hwDecode ? ' + hw decode' : ''}`
    failures.push(`${label}: ${why}`)
    console.warn(`[VideoTools] ${setup.encoder} trial on ${label}: ${why}`)
  }
  return null
}

class WrongPictureError extends Error {
  kept?: string

  constructor(
    readonly encoder: HevcEncoder,
    detail: string
  ) {
    super(`${t('optimize.errPicture', { encoder: ENCODER_LABELS[encoder] })} (${detail})`)
  }
}

function describeColors(want: FrameColor | null, got: FrameColor | null): string {
  const show = (c: FrameColor | null): string => (c ? `${c.y.toFixed(0)}/${c.u.toFixed(0)}/${c.v.toFixed(0)}` : 'no frame')
  return `Y/U/V source ${show(want)}, result ${show(got)}`
}

/** On "auto" an encoder whose finished file turns out wrong is dropped and the job runs again with the next one */
export async function startOptimize(
  id: string,
  options: OptimizeOptions,
  win: BrowserWindow,
  exclude: HevcEncoder[] = []
): Promise<OptimizeResult> {
  try {
    const result = await runOptimize(id, options, win, exclude)
    return { ...result, skipped: [...new Set([...exclude, ...result.skipped])] }
  } catch (err) {
    if (err instanceof WrongPictureError && options.encoder === 'auto') {
      return startOptimize(id, options, win, [...exclude, err.encoder])
    }
    throw err
  }
}

async function runOptimize(
  id: string,
  options: OptimizeOptions,
  win: BrowserWindow,
  exclude: HevcEncoder[]
): Promise<OptimizeResult> {
  if (optimizeBusy()) throw new OptimizeError('busy', t('optimize.errBusy'))
  const current: Job = { id, helpers: new Set(), cancelled: state.quickRunning && state.quickCancelled }
  state.job = current
  try {
    return await runOptimizeJob(current, id, options, win, exclude)
  } catch (err) {
    if (err instanceof WrongPictureError && options.encoder === 'auto') {
      // the next encoder's result is what counts, the rejected file would only sit in the folder.
      // The job is held until then, so nothing can start or be cancelled in between
      if (err.kept) await fs.promises.rm(err.kept, { force: true }).catch(() => undefined)
      if (current.cancelled) throw new OptimizeError('cancelled', t('optimize.errCancelled'))
    }
    throw err
  } finally {
    state.job = null
  }
}

function stopIfCancelled(current: Job): void {
  if (current.cancelled) throw new OptimizeError('cancelled', t('optimize.errCancelled'))
}

interface EncoderChoice {
  chosen?: EncoderOption
  skipped: HevcEncoder[]
}

async function chooseEncoder(
  current: Job,
  file: string,
  info: VideoInfo,
  options: OptimizeOptions,
  exclude: HevcEncoder[]
): Promise<EncoderChoice> {
  const skipped: HevcEncoder[] = []
  if (streamCopyOnly(info, options)) return { skipped }

  const available = (await getVideoToolsStatus()).encoders
  const candidates =
    options.encoder === 'auto'
      ? ENCODER_RANKING.filter((e) => !exclude.includes(e)).flatMap((e) => available.filter((o) => o.encoder === e).slice(0, 1))
      : [pickEncoder(options.encoder, available)].filter((o): o is EncoderOption => !!o)
  if (candidates.length === 0) throw new OptimizeError('skip', t('optimize.errNoEncoder'))

  const trialFailures: string[] = []
  for (const candidate of candidates) {
    const passed = await trialPasses(current, candidate, file, info, options, trialFailures)
    stopIfCancelled(current)
    if (passed) return { chosen: passed, skipped }
    skipped.push(candidate.encoder)
  }
  const label = t('optimize.errPicture', { encoder: ENCODER_LABELS[candidates[candidates.length - 1].encoder] })
  throw new Error(trialFailures.length ? `${label} (${trialFailures.join('; ')})` : label)
}

async function requireDiskSpace(dir: string, info: VideoInfo): Promise<void> {
  const stats = await fs.promises.statfs(dir)
  // the copy of the original lives next to the video as well
  const room = getVideoToolSettings().backupOriginal ? 2.2 : 1.2
  if (stats.bavail * stats.bsize < info.size * room) throw new Error(t('optimize.errSpace'))
}

type SendProgress = (progress: Omit<OptimizeProgress, 'itemId'>) => void

function runFfmpeg(current: Job, bin: string, binArgs: string[], total: number, send: SendProgress): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (current.cancelled) {
      reject(new OptimizeError('cancelled', t('optimize.errCancelled')))
      return
    }
    const child = spawn(bin, binArgs, { stdio: ['ignore', 'pipe', 'pipe'] })
    current.child = child
    let errorTail = ''
    let lastSent = 0
    child.stdout.on('data', (chunk: Buffer) => {
      const seconds = parseProgressSeconds(chunk.toString())
      if (seconds === undefined || total <= 0 || Date.now() - lastSent < 400) return
      lastSent = Date.now()
      send({ stage: 'encoding', percentage: Math.min(99, Math.round((seconds / total) * 100)) })
    })
    child.stderr.on('data', (chunk: Buffer) => {
      errorTail = (errorTail + chunk.toString()).slice(-1500)
    })
    child.on('error', reject)
    child.on('close', (code) => {
      if (current.cancelled) reject(new OptimizeError('cancelled', t('optimize.errCancelled')))
      else if (code === 0) resolve()
      else reject(new Error(t('optimize.errFailed', { detail: errorTail.trim().split('\n').slice(-3).join(' ') })))
    })
  })
}

// a hardware encoder can go wrong part way through, so three places of the finished file are compared
async function checkPicture(
  current: Job,
  chosen: EncoderOption,
  file: string,
  temp: string,
  options: OptimizeOptions,
  info: VideoInfo,
  total: number
): Promise<void> {
  const scaled = options.scale ? scaleFilter(info, options.scale, options.scale.mode) : null
  for (const fraction of [0.15, 0.5, 0.85]) {
    const at = total * fraction
    const sourceAt = sourceTimeAt(options.cut, at, info.duration)
    const [want, got] = await Promise.all([
      frameColor(chosen.source, ['-i', file], sourceAt, scaled ? [scaled] : [], current).catch((err: Error) => {
        console.warn(`[VideoTools] source frame at ${sourceAt.toFixed(1)} s is unreadable: ${err.message.slice(0, 200)}`)
        return null
      }),
      frameColor(chosen.source, ['-i', temp], at, [], current)
    ])
    stopIfCancelled(current)
    // no source frame there (the container is longer than its video, or the source is damaged): nothing to compare against
    if (!want) continue
    if (!got || !colorsMatch(want, got)) {
      const detail = `at ${at.toFixed(1)} s, ${describeColors(want, got)}`
      console.warn(`[VideoTools] ${chosen.encoder} picture check failed ${detail}`)
      const key = badKey(chosen.source, chosen.encoder)
      const failures = (pictureFailures.get(key) ?? 0) + 1
      pictureFailures.set(key, failures)
      if (failures >= PICTURE_FAILURES_TO_BAN) badEncoders.add(key)
      throw new WrongPictureError(chosen.encoder, detail)
    }
  }
}

// kept next to the video so the file can be looked at, the picture check may be wrong as well
async function keepRejected(file: string, temp: string, err: WrongPictureError): Promise<void> {
  const parsed = path.parse(file)
  const kept = path.join(parsed.dir, `${parsed.name} (${err.encoder} rejected)${path.extname(temp)}`)
  try {
    await fs.promises.rm(kept, { force: true })
    await fs.promises.rename(temp, kept)
    err.kept = kept
    err.message += ` ${t('optimize.keptRejected', { path: kept })}`
    console.warn(`[VideoTools] kept the rejected file as ${kept}`)
  } catch {
    await fs.promises.rm(temp, { force: true })
  }
}

async function runOptimizeJob(
  current: Job,
  id: string,
  options: OptimizeOptions,
  win: BrowserWindow,
  exclude: HevcEncoder[]
): Promise<OptimizeResult> {
  const { dir, file } = requireVideo(id)
  if (getWallpapersInUse().has(id)) throw new OptimizeError('skip', t('optimize.errInUse'))
  const info = await probeFile(file, current)
  stopIfCancelled(current)
  validateOptions(info, options)

  const { chosen, skipped } = await chooseEncoder(current, file, info, options, exclude)
  stopIfCancelled(current)
  await requireDiskSpace(dir, info)

  const sourceExt = path.extname(file)
  const ext = chosen ? outputExtension(sourceExt) : sourceExt
  const temp = tempNameFor(file, ext)
  current.temp = temp
  await fs.promises.rm(temp, { force: true })

  const args = buildFfmpegArgs({
    source: file,
    dest: temp,
    info,
    options,
    encoder: chosen?.encoder,
    vaapiDevice: chosen?.device,
    hwDecode: chosen?.hwDecode
  })
  const [bin, binArgs] = command(chosen?.source ?? (hasSource('system') ? 'system' : 'downloaded'), 'ffmpeg', args, true)
  const total = outputDuration(info, options.cut)
  const send = progressSender(win, id)

  try {
    await runFfmpeg(current, bin, binArgs, total, send)
    const newSize = (await fs.promises.stat(temp)).size
    if (newSize === 0) throw new Error(t('optimize.errFailed', { detail: t('optimize.detailEmpty') }))
    if (chosen) await checkPicture(current, chosen, file, temp, options, info, total)
    stopIfCancelled(current)
    if (chosen) pictureFailures.delete(badKey(chosen.source, chosen.encoder))
    await fsyncPath(temp)
    // closing the dialog during the flush cancels the job, and nobody is left to decide about a staged result
    stopIfCancelled(current)
    state.staged = {
      id,
      root: dir,
      temp,
      original: file,
      final: freeFinalName(file, ext),
      info,
      cutApplied: !!options.cut
    }
    send({ stage: 'done', percentage: 100 })
    return { originalSize: info.size, newSize, encoder: chosen?.encoder, skipped }
  } catch (err) {
    if (err instanceof WrongPictureError) await keepRejected(file, temp, err)
    else await fs.promises.rm(temp, { force: true })
    send({ stage: 'error', percentage: 0, message: (err as Error).message })
    throw err
  }
}

export function cancelOptimize(): void {
  if (state.quickRunning) state.quickCancelled = true
  if (!state.job) return
  state.job.cancelled = true
  state.job.child?.kill('SIGTERM')
  for (const helper of state.job.helpers) helper.kill('SIGTERM')
}
