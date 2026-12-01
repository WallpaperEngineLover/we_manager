import * as fs from 'fs'
import * as path from 'path'
import {
  ENCODER_RANKING,
  encoderArgs,
  colorsMatch,
  type EncoderOption,
  type HevcEncoder,
  type VideoToolsStatus
} from '@shared/video-tools'
import { invalidateHostCommandCache } from '../utils/flatpak'
import { invalidateCommandCache } from '../utils/platform'
import { assetPattern, frameColor, hasSource, renderDevices, run, scratchDir, type Source } from './video-ffmpeg'

export type ProbeVerdict = 'ok' | 'wrong' | 'error'

async function probeEncoder(source: Source, encoder: HevcEncoder, device?: string): Promise<ProbeVerdict> {
  const enc = encoderArgs(encoder, 8, device)
  let probe: string
  try {
    probe = path.join(await scratchDir(), `probe-${process.pid}-${encoder}.mkv`)
  } catch {
    return 'error'
  }
  const lavfi = 'testsrc2=s=640x360:d=1:r=10'
  const args = [
    '-hide_banner',
    '-nostdin',
    '-loglevel',
    'error',
    '-y',
    ...enc.input,
    '-f',
    'lavfi',
    '-i',
    lavfi,
    ...(enc.filter ? ['-vf', enc.filter] : []),
    ...enc.output,
    probe
  ]
  try {
    await run(source, 'ffmpeg', args, 20_000)
    const [want, got] = await Promise.all([
      frameColor(source, ['-f', 'lavfi', '-i', lavfi]),
      frameColor(source, ['-i', probe])
    ])
    return want && got && colorsMatch(want, got) ? 'ok' : 'wrong'
  } catch {
    return 'error'
  } finally {
    await fs.promises.rm(probe, { force: true })
  }
}

 interface EncoderProbe {
  working: EncoderOption[]
  wrong: EncoderOption[]
}

/**
 * ffmpeg lists encoders it was built with, whether this machine can use them is only known by trying one.
 * VAAPI is tried on every render node: a machine with an iGPU and a graphics card has two, and only one may encode correctly.
 */
async function workingEncoders(source: Source): Promise<EncoderProbe> {
  const result: EncoderProbe = { working: [], wrong: [] }
  let listed: string
  try {
    listed = await run(source, 'ffmpeg', ['-hide_banner', '-encoders'], 15_000)
  } catch {
    return result
  }
  for (const encoder of ENCODER_RANKING) {
    if (!new RegExp(`\\s${encoder}\\s`).test(listed)) continue
    const devices: (string | undefined)[] = encoder === 'hevc_vaapi' ? renderDevices() : [undefined]
    let sawWrong = false
    let works = false
    for (const device of devices) {
      const verdict = await probeEncoder(source, encoder, device)
      if (verdict === 'ok') {
        result.working.push({ encoder, source, device })
        works = true
        break
      }
      if (verdict === 'wrong') {
        sawWrong = true
        console.warn(`[VideoTools] ${encoder}${device ? ` on ${device}` : ''} writes a wrong picture`)
      }
    }
    if (!works && sawWrong) result.wrong.push({ encoder, source })
  }
  return result
}

export const badEncoders = new Set<string>()
export const pictureFailures = new Map<string, number>()
export const PICTURE_FAILURES_TO_BAN = 2

export function badKey(source: Source, encoder: HevcEncoder): string {
  return `${source}:${encoder}`
}

const EMPTY_PROBE_KEPT_MS = 60_000
export const encoderCache = new Map<Source, Promise<EncoderProbe>>()

function encodersOf(source: Source): Promise<EncoderProbe> {
  const cached = encoderCache.get(source)
  if (cached) return cached
  if (source === 'system') {
    for (const tool of ['ffmpeg', 'ffprobe']) {
      invalidateCommandCache(tool)
      invalidateHostCommandCache(tool)
    }
  }
  if (!hasSource(source)) return Promise.resolve({ working: [], wrong: [] })
  const probing = workingEncoders(source).then(
    (probe) => {
      if (probe.working.length === 0 && probe.wrong.length === 0) {
        setTimeout(() => { if (encoderCache.get(source) === probing) encoderCache.delete(source) }, EMPTY_PROBE_KEPT_MS).unref()
      }
      return probe
    },
    (err: unknown) => {
      encoderCache.delete(source)
      throw err
    }
  )
  encoderCache.set(source, probing)
  return probing
}

export async function getVideoToolsStatus(): Promise<VideoToolsStatus> {
  const options: EncoderOption[] = []
  const wrong: EncoderOption[] = []
  for (const source of ['system', 'downloaded'] as const) {
    const probe = await encodersOf(source)
    for (const option of probe.working) {
      if (badEncoders.has(badKey(source, option.encoder))) {
        wrong.push({ encoder: option.encoder, source })
        continue
      }
      if (!options.some((o) => o.encoder === option.encoder)) options.push(option)
    }
    wrong.push(...probe.wrong)
  }
  return {
    encoders: options,
    wrong: wrong.filter((w) => !options.some((o) => o.encoder === w.encoder)),
    downloaded: hasSource('downloaded'),
    canDownload: assetPattern() !== null
  }
}
