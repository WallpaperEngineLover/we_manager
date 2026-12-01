import { spawnSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildFfmpegArgs, type OptimizeOptions, type VideoInfo } from '@shared/video-tools'

const has = (bin: string, args: string[]): boolean => spawnSync(bin, args, { stdio: 'ignore' }).status === 0
const encoders = has('ffmpeg', ['-version']) ? spawnSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8' }).stdout : ''
const hasWebm = /\blibvpx\b/.test(encoders) && /\blibvorbis\b/.test(encoders)
const usable = has('ffprobe', ['-version']) && /\blibx265\b/.test(encoders) && /\blibx264\b|\bmpeg4\b/.test(encoders)

let dir = ''
const source = (name: string): string => path.join(dir, name)

function ffmpeg(args: string[]): void {
  const run = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...args], { encoding: 'utf8' })
  if (run.status !== 0) throw new Error(`ffmpeg ${args.join(' ')}: ${run.stderr}`)
}

interface Streams {
  video: { codec: string; width: number; height: number; fps: number; tag: string } | null
  audio: boolean
  duration: number
}

function inspect(file: string): Streams {
  const run = spawnSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], { encoding: 'utf8' })
  const json = JSON.parse(run.stdout) as {
    streams: { codec_type: string; codec_name: string; width?: number; height?: number; avg_frame_rate?: string; codec_tag_string?: string }[]
    format: { duration: string }
  }
  const video = json.streams.find((s) => s.codec_type === 'video')
  const [num, den] = (video?.avg_frame_rate ?? '0/1').split('/').map(Number)
  return {
    video: video ? { codec: video.codec_name, width: video.width ?? 0, height: video.height ?? 0, fps: num / (den || 1), tag: video.codec_tag_string ?? '' } : null,
    audio: json.streams.some((s) => s.codec_type === 'audio'),
    duration: Number(json.format.duration)
  }
}

function infoOf(file: string, codec = 'h264'): VideoInfo {
  const found = inspect(file)
  return {
    codec,
    width: found.video?.width ?? 0,
    height: found.video?.height ?? 0,
    fps: found.video?.fps ?? 0,
    duration: found.duration,
    size: fs.statSync(file).size,
    bitDepth: 8,
    hasAudio: found.audio
  }
}

function convert(from: string, to: string, options: OptimizeOptions): Streams {
  const args = buildFfmpegArgs({ source: from, dest: to, info: infoOf(from), options, encoder: options.cut?.copy ? undefined : 'libx265' })
  const run = spawnSync('ffmpeg', args, { encoding: 'utf8' })
  expect({ status: run.status, stderr: run.stderr }).toMatchObject({ status: 0 })
  return inspect(to)
}

describe.skipIf(!usable)('the ffmpeg arguments against a real ffmpeg', () => {
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'we-ffmpeg-real-'))
    const codec = /\blibx264\b/.test(encoders) ? 'libx264' : 'mpeg4'
    const video = ['-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=4']
    const sound = ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=4']
    ffmpeg([...video, ...sound, '-c:v', codec, '-pix_fmt', 'yuv420p', '-g', '15', '-c:a', 'aac', '-shortest', source('sound.mp4')])
    ffmpeg([...video, '-c:v', codec, '-pix_fmt', 'yuv420p', '-g', '15', source('silent.mp4')])
    if (hasWebm) ffmpeg([...video, ...sound, '-c:v', 'libvpx', '-b:v', '300k', '-c:a', 'libvorbis', '-shortest', source('clip.webm')])
  })

  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('converts to H.265 and keeps size, sound and length', () => {
    const out = convert(source('sound.mp4'), source('plain.mp4'), { encoder: 'libx265' })
    expect(out.video).toMatchObject({ codec: 'hevc', width: 320, height: 180 })
    expect(out.audio).toBe(true)
    expect(out.duration).toBeCloseTo(4, 0)
  })

  it('tags an H.265 mp4 as hvc1 so players accept it', () => {
    expect(convert(source('silent.mp4'), source('tagged.mp4'), { encoder: 'libx265' }).video?.tag).toBe('hvc1')
  })

  it('takes the sound off with removeAudio', () => {
    const out = convert(source('sound.mp4'), source('mute.mp4'), { encoder: 'libx265', removeAudio: true })
    expect(out.audio).toBe(false)
    expect(out.video?.codec).toBe('hevc')
  })

  it('caps the frame rate', () => {
    const out = convert(source('silent.mp4'), source('slow.mp4'), { encoder: 'libx265', fps: 15 })
    expect(out.video?.fps).toBeCloseTo(15, 0)
  })

  it('scales in fit and fill mode to even sizes', () => {
    const fit = convert(source('silent.mp4'), source('fit.mp4'), { encoder: 'libx265', scale: { width: 160, height: 160, mode: 'fit' } })
    expect(fit.video?.width).toBe(160)
    expect(fit.video?.height).toBe(90)
    const fill = convert(source('silent.mp4'), source('fill.mp4'), { encoder: 'libx265', scale: { width: 100, height: 100, mode: 'fill' } })
    expect(fill.video).toMatchObject({ width: 100, height: 100 })
  })

  it('re-encodes one cut range and keeps the sound in step', () => {
    const out = convert(source('sound.mp4'), source('cut.mp4'), { encoder: 'libx265', cut: { start: 1, end: 3 } })
    expect(out.duration).toBeGreaterThan(1.8)
    expect(out.duration).toBeLessThan(2.4)
    expect(out.audio).toBe(true)
  })

  it('joins several cut ranges with their sound', () => {
    const out = convert(source('sound.mp4'), source('joined.mp4'), { encoder: 'libx265', cut: { start: 0, end: 1, more: [{ start: 2, end: 3 }] } })
    expect(out.duration).toBeGreaterThan(1.8)
    expect(out.duration).toBeLessThan(2.4)
    expect(out.audio).toBe(true)
    expect(out.video?.codec).toBe('hevc')
  })

  it('joins several cut ranges of a video without sound', () => {
    const out = convert(source('silent.mp4'), source('joined-silent.mp4'), { encoder: 'libx265', cut: { start: 0.5, end: 1.5, more: [{ start: 2.5, end: 3.5 }] } })
    expect(out.audio).toBe(false)
    expect(out.duration).toBeGreaterThan(1.8)
    expect(out.duration).toBeLessThan(2.4)
  })

  it('joins cut ranges and drops the sound when asked to', () => {
    const out = convert(source('sound.mp4'), source('joined-mute.mp4'), { encoder: 'libx265', removeAudio: true, cut: { start: 0, end: 1, more: [{ start: 2, end: 3 }] } })
    expect(out.audio).toBe(false)
  })

  it('cuts by copying streams and keeps the codec', () => {
    const out = convert(source('sound.mp4'), source('fast.mp4'), { encoder: 'auto', cut: { start: 0, end: 2, copy: true } })
    expect(out.video?.codec).not.toBe('hevc')
    expect(out.duration).toBeGreaterThan(1)
    expect(out.duration).toBeLessThan(3.5)
  })

  it.skipIf(!hasWebm)('puts an H.265 result of a webm into a container that holds it', () => {
    const out = convert(source('clip.webm'), source('clip.mkv'), { encoder: 'libx265' })
    expect(out.video?.codec).toBe('hevc')
    expect(out.audio).toBe(true)
  })

  it('gives the same picture size twice: a second pass over the result changes nothing', () => {
    const first = convert(source('silent.mp4'), source('again-1.mp4'), { encoder: 'libx265' })
    const second = convert(source('again-1.mp4'), source('again-2.mp4'), { encoder: 'libx265', force: true })
    expect(second.video).toMatchObject({ codec: 'hevc', width: first.video?.width, height: first.video?.height })
  })
})
