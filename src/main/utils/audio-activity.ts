import { spawn } from 'child_process'
import { hostCommand, isFlatpak, isHostCommandAvailable } from './flatpak'
import { parentPid, parentSnapshot } from './processes'
import { execFileAsync } from './exec'

interface SinkInput {
  index?: number
  sink?: number
  corked?: boolean
  mute?: boolean
  properties?: Record<string, string>
}

export interface PlayingStream {
  pid: number
  binary: string
  index?: number
  sink?: number
}

/** The streams that are playing right now, with the process each belongs to (0 when the server does not say) */
export function playingStreams(json: string): PlayingStream[] {
  let inputs: unknown
  try {
    inputs = JSON.parse(json)
  } catch {
    return []
  }
  if (!Array.isArray(inputs)) return []

  return (inputs as SinkInput[])
    .filter((input) => input.corked === false && input.mute !== true)
    .map((input) => ({
      pid: Number(input.properties?.['application.process.id']) || 0,
      binary: input.properties?.['application.process.binary'] ?? input.properties?.['application.name'] ?? '',
      index: typeof input.index === 'number' ? input.index : undefined,
      sink: typeof input.sink === 'number' ? input.sink : undefined
    }))
}

/** Wallpaper Engine counts an audio session as playing while its peak meter is above this (wallpaper64 sub_140138B80) */
export const AUDIBLE_PEAK = 0.001
const SAMPLE_MS = 400
const MIN_SAMPLE_BYTES = 800

export function peakOfS16le(pcm: Buffer): number {
  let peak = 0
  for (let i = 0; i + 1 < pcm.length; i += 2) {
    const value = Math.abs(pcm.readInt16LE(i))
    if (value > peak) peak = value
  }
  return peak / 32768
}

export async function anyAudible(
  streams: readonly PlayingStream[],
  sample: (stream: PlayingStream) => Promise<number | null>
): Promise<boolean> {
  const peaks = await Promise.all(streams.map(sample))
  return peaks.some((peak) => peak === null || peak > AUDIBLE_PEAK)
}

function sampleStreamPeak(index: number, sinkName: string): Promise<number | null> {
  if (!isHostCommandAvailable('parec')) return Promise.resolve(null)
  const [cmd, args] = hostCommand(
    'parec',
    ['--device', `${sinkName}.monitor`, `--monitor-stream=${index}`, '--format=s16le', '--rate=8000', '--channels=1', '--latency-msec=40', '--raw'],
    { dieWithApp: true }
  )

  return new Promise((resolve) => {
    const chunks: Buffer[] = []
    let settled = false
    const settle = (value: number | null): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(value)
    }
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'ignore'] })
    } catch {
      resolve(null)
      return
    }
    const timer = setTimeout(() => {
      child.kill('SIGTERM')
      const pcm = Buffer.concat(chunks)
      settle(pcm.length >= MIN_SAMPLE_BYTES ? peakOfS16le(pcm) : null)
    }, SAMPLE_MS)
    child.stdout?.on('data', (chunk: Buffer) => chunks.push(chunk))
    child.on('error', () => settle(null))
    child.on('close', () => {
      const pcm = Buffer.concat(chunks)
      settle(pcm.length >= MIN_SAMPLE_BYTES ? peakOfS16le(pcm) : null)
    })
  })
}

async function sinkNames(): Promise<Map<number, string> | null> {
  try {
    const { stdout } = await execFileAsync(...hostCommand('pactl', ['--format=json', 'list', 'sinks']), {
      timeout: 3000,
      maxBuffer: 4 * 1024 * 1024,
      encoding: 'utf8'
    })
    const sinks = JSON.parse(stdout) as { index?: number; name?: string }[]
    const names = new Map<number, string>()
    for (const sink of sinks) if (typeof sink.index === 'number' && sink.name) names.set(sink.index, sink.name)
    return names
  } catch {
    return null
  }
}

async function descendsFrom(pid: number, owners: ReadonlySet<number>, snapshot: Map<number, number> | null): Promise<boolean> {
  let current = pid
  for (let depth = 0; depth < 12 && current > 1; depth++) {
    if (owners.has(current)) return true
    current = snapshot ? (snapshot.get(current) ?? 0) : await parentPid(current)
  }
  return false
}

let warned = false

const SINK_INPUT_ARGS = ['--format=json', 'list', 'sink-inputs']

function pactl(): [string, string[]] {
  return hostCommand('pactl', SINK_INPUT_ARGS)
}

export async function isAudioDetectionAvailable(): Promise<boolean> {
  try {
    await execFileAsync(...pactl(), { timeout: 3000, maxBuffer: 4 * 1024 * 1024 })
    return true
  } catch {
    return false
  }
}

/**
 * Whether anything but the wallpaper engines (and this app) is playing sound. `owners` are the pids whose sound does not
 * count, their children are skipped too (the web wallpaper host, Chromium's audio process).
 */
export async function isAudioPlaying(owners: ReadonlySet<number>): Promise<boolean> {
  let stdout: string
  try {
    ;({ stdout } = await execFileAsync(...pactl(), {
      timeout: 3000,
      maxBuffer: 4 * 1024 * 1024,
      encoding: 'utf8'
    }))
  } catch (err) {
    if (!warned) {
      warned = true
      console.warn('[AppRules] cannot ask the sound server for playing streams (pactl):', (err as Error).message)
    }
    return false
  }

  const snapshot = isFlatpak() ? await parentSnapshot() : null
  const counted: PlayingStream[] = []
  for (const stream of playingStreams(stdout)) {
    if (/wallpaperengine/i.test(stream.binary)) continue
    if (stream.pid > 0 && (await descendsFrom(stream.pid, owners, snapshot))) continue
    counted.push(stream)
  }
  if (counted.length === 0) return false

  const names = await sinkNames()
  return anyAudible(counted, async (stream) => {
    const sink = stream.sink === undefined ? undefined : names?.get(stream.sink)
    return stream.index === undefined || sink === undefined ? null : sampleStreamPeak(stream.index, sink)
  })
}
