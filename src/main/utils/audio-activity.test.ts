import { EventEmitter } from 'events'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  flatpak: false,
  hostHas: true,
  exec: vi.fn<(file: string, args: string[], opts: unknown) => Promise<{ stdout: string }>>(),
  parents: new Map<number, number>(),
  parentOf: vi.fn<(pid: number) => Promise<number>>(),
  pcm: null as Buffer | null,
  spawnThrows: false
}))

vi.mock('child_process', () => ({
  spawn: () => {
    if (m.spawnThrows) throw new Error('nope')
    const child = new EventEmitter() as EventEmitter & { stdout: EventEmitter; kill: () => void }
    child.stdout = new EventEmitter()
    child.kill = () => undefined
    setImmediate(() => {
      if (m.pcm) child.stdout.emit('data', m.pcm)
      child.emit('close')
    })
    return child
  }
}))
vi.mock('./flatpak', () => ({
  hostCommand: (c: string, a: string[]) => [c, a],
  isFlatpak: () => m.flatpak,
  isHostCommandAvailable: () => m.hostHas
}))
vi.mock('./processes', () => ({ parentPid: m.parentOf, parentSnapshot: () => Promise.resolve(m.parents) }))
vi.mock('./exec', () => ({ execFileAsync: m.exec }))

const audio = await import('./audio-activity')

const pcmOf = (value: number, samples = 500) => {
  const buf = Buffer.alloc(samples * 2)
  for (let i = 0; i < samples; i++) buf.writeInt16LE(value, i * 2)
  return buf
}

const sinkInputs = (inputs: unknown[]) => JSON.stringify(inputs)
const stream = (extra: Record<string, unknown> = {}) => ({
  index: 3, sink: 0, corked: false, mute: false,
  properties: { 'application.process.id': '500', 'application.process.binary': 'mpv' }, ...extra
})

beforeEach(() => {
  vi.clearAllMocks()
  m.flatpak = false
  m.hostHas = true
  m.parents = new Map()
  m.pcm = null
  m.spawnThrows = false
  m.parentOf.mockResolvedValue(1)
})

describe('playingStreams', () => {
  it('keeps the streams that are playing and not muted', () => {
    const json = sinkInputs([stream(), stream({ corked: true }), stream({ mute: true }), stream({ properties: { 'application.name': 'Chrome' }, index: 4 })])
    expect(audio.playingStreams(json)).toEqual([
      { pid: 500, binary: 'mpv', index: 3, sink: 0 },
      { pid: 0, binary: 'Chrome', index: 4, sink: 0 }
    ])
  })

  it('survives bad json', () => {
    expect(audio.playingStreams('nope')).toEqual([])
    expect(audio.playingStreams('{}')).toEqual([])
  })
})

describe('peaks', () => {
  it('measures the loudest sample', () => {
    expect(audio.peakOfS16le(pcmOf(16384))).toBeCloseTo(0.5, 2)
    expect(audio.peakOfS16le(pcmOf(-32768))).toBe(1)
    expect(audio.peakOfS16le(Buffer.alloc(0))).toBe(0)
  })

  it('is audible when a stream is loud or could not be measured', async () => {
    const streams = [{ pid: 1, binary: 'a' }, { pid: 2, binary: 'b' }]
    await expect(audio.anyAudible(streams, async () => 0)).resolves.toBe(false)
    await expect(audio.anyAudible(streams, async (s) => (s.pid === 2 ? 0.5 : 0))).resolves.toBe(true)
    await expect(audio.anyAudible(streams, async () => null)).resolves.toBe(true)
    await expect(audio.anyAudible([], async () => 1)).resolves.toBe(false)
  })
})

describe('isAudioDetectionAvailable', () => {
  it('is true when pactl answers', async () => {
    m.exec.mockResolvedValue({ stdout: '[]' })
    await expect(audio.isAudioDetectionAvailable()).resolves.toBe(true)
    m.exec.mockRejectedValue(new Error('x'))
    await expect(audio.isAudioDetectionAvailable()).resolves.toBe(false)
  })
})

describe('isAudioPlaying', () => {
  function pactl(inputs: unknown[], sinks: unknown[] = [{ index: 0, name: 'alsa_output' }]) {
    m.exec.mockImplementation(async (_f, args) => ({ stdout: args.includes('sinks') ? JSON.stringify(sinks) : sinkInputs(inputs) }))
  }

  it('is false when pactl fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    m.exec.mockRejectedValue(new Error('no pactl'))
    await expect(audio.isAudioPlaying(new Set())).resolves.toBe(false)
  })

  it('is false without streams, and ignores the engine and its own children', async () => {
    pactl([])
    await expect(audio.isAudioPlaying(new Set())).resolves.toBe(false)
    pactl([stream({ properties: { 'application.process.id': '9', 'application.process.binary': 'linux-wallpaperengine' } })])
    await expect(audio.isAudioPlaying(new Set())).resolves.toBe(false)
    m.parentOf.mockImplementation(async (pid) => (pid === 500 ? 77 : 1))
    pactl([stream()])
    await expect(audio.isAudioPlaying(new Set([77]))).resolves.toBe(false)
  })

  it('follows the parents from one snapshot inside a Flatpak', async () => {
    m.flatpak = true
    m.parents = new Map([[500, 600], [600, 77]])
    pactl([stream()])
    await expect(audio.isAudioPlaying(new Set([77]))).resolves.toBe(false)
  })

  it('measures the stream and says whether it is loud', async () => {
    pactl([stream()])
    m.pcm = pcmOf(8000)
    await expect(audio.isAudioPlaying(new Set())).resolves.toBe(true)
    m.pcm = pcmOf(0)
    await expect(audio.isAudioPlaying(new Set())).resolves.toBe(false)
  })

  it('counts it as playing when it cannot be measured', async () => {
    pactl([stream()])
    m.pcm = Buffer.alloc(10)
    await expect(audio.isAudioPlaying(new Set())).resolves.toBe(true)
    m.hostHas = false
    await expect(audio.isAudioPlaying(new Set())).resolves.toBe(true)
    m.hostHas = true
    m.spawnThrows = true
    await expect(audio.isAudioPlaying(new Set())).resolves.toBe(true)
    m.spawnThrows = false
    pactl([stream({ sink: undefined })])
    await expect(audio.isAudioPlaying(new Set())).resolves.toBe(true)
  })
})
