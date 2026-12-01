import { describe, expect, it, vi } from 'vitest'
import type { VideoProbe, VideoToolsStatus } from '@shared/video-tools'

vi.hoisted(() => {
  const store = new Map<string, string>()
  const g = globalThis as Record<string, unknown>
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) }
  Object.defineProperty(globalThis, 'navigator', { value: { languages: ['en'] }, configurable: true })
  g.document = { documentElement: {} }
})

const { optimizePlan } = await import('./optimizePlan')

function probe(patch: Record<string, unknown> = {}): VideoProbe {
  return {
    info: { codec: 'h264', width: 3840, height: 2160, fps: 60, duration: 100, size: 1_000_000, hasAudio: true, ...patch },
    screens: [],
    trim: [],
    previewUrl: null
  } as unknown as VideoProbe
}

const status = (encoders: string[]): VideoToolsStatus => ({ encoders: encoders.map((encoder) => ({ encoder })), wrong: [] }) as unknown as VideoToolsStatus

const form = {
  mode: 'fit' as const,
  target: '',
  customW: '1920',
  customH: '1080',
  scaleOn: false,
  cutOn: false,
  cutParts: [{ start: '0:00', end: '1:40' }],
  fastCut: false,
  force: false,
  convert: true,
  audioOff: false,
  fpsOn: false,
  fpsPick: '30',
  fpsText: '30'
}

const choices = [
  { key: 'preset:1080p', label: '1080p', width: 1920, height: 1080 },
  { key: 'preset:720p', label: '720p', width: 1280, height: 720 }
]

describe('optimizePlan', () => {
  it('converts an h264 video and starts when an encoder exists', () => {
    const plan = optimizePlan(form, choices, probe(), status(['libx265']), 'ready')
    expect(plan).toMatchObject({ hevc: false, reencode: true, needsEncoder: true, nothingToDo: false, canStart: true, noEncoder: false })
  })

  it('does not start without an encoder or outside the ready phase', () => {
    expect(optimizePlan(form, choices, probe(), status([]), 'ready').canStart).toBe(false)
    expect(optimizePlan(form, choices, probe(), status([]), 'ready').noEncoder).toBe(true)
    expect(optimizePlan(form, choices, probe(), status(['libx265']), 'running').canStart).toBe(false)
    expect(optimizePlan(form, choices, probe(), null, 'ready').canStart).toBe(true)
  })

  it('has nothing to do for an hevc video with every option off', () => {
    const plan = optimizePlan(form, choices, probe({ codec: 'hevc' }), status(['libx265']), 'ready')
    expect(plan).toMatchObject({ hevc: true, nothingToDo: true, reencode: false, needsEncoder: false, canStart: false })
    expect(optimizePlan({ ...form, force: true }, choices, probe({ codec: 'hevc' }), status(['libx265']), 'ready')).toMatchObject({
      nothingToDo: false,
      needsEncoder: true,
      canStart: true
    })
  })

  it('removing the audio of an hevc video needs no encoder', () => {
    const plan = optimizePlan({ ...form, audioOff: true }, choices, probe({ codec: 'hevc' }), status([]), 'ready')
    expect(plan).toMatchObject({ dropAudio: true, nothingToDo: false, needsEncoder: false, canStart: true })
    expect(optimizePlan({ ...form, audioOff: true }, choices, probe({ codec: 'hevc', hasAudio: false }), status([]), 'ready').dropAudio).toBe(false)
  })

  it('picks the first target that exists and falls back to custom', () => {
    expect(optimizePlan(form, choices, probe(), null, 'ready')).toMatchObject({ picked: 'preset:1080p', box: { width: 1920, height: 1080 } })
    expect(optimizePlan({ ...form, target: 'preset:720p' }, choices, probe(), null, 'ready').picked).toBe('preset:720p')
    expect(optimizePlan({ ...form, target: 'gone' }, choices, probe(), null, 'ready').picked).toBe('preset:1080p')
    expect(optimizePlan({ ...form, target: 'custom', customW: '640', customH: '360' }, choices, probe(), null, 'ready')).toMatchObject({
      picked: 'custom',
      box: { width: 640, height: 360 },
      outSize: { width: 640, height: 360 }
    })
    expect(optimizePlan(form, [], probe(), null, 'ready')).toMatchObject({ picked: 'custom' })
  })

  it('refuses a downscale that would not make the video smaller', () => {
    const plan = optimizePlan(
      { ...form, scaleOn: true, target: 'custom', customW: '5000', customH: '5000' },
      choices,
      probe(),
      status(['libx265']),
      'ready'
    )
    expect(plan.outSize).toBeNull()
    expect(plan.canStart).toBe(false)
  })

  it('allows the fast cut only for a single cut without other work', () => {
    const cut = { ...form, cutOn: true, fastCut: true }
    expect(optimizePlan(cut, choices, probe(), status(['libx265']), 'ready')).toMatchObject({ fastCutAllowed: true, copying: true, reencode: true })
    expect(optimizePlan({ ...cut, convert: false }, choices, probe(), status(['libx265']), 'ready')).toMatchObject({ copying: true, reencode: false })
    expect(optimizePlan({ ...cut, scaleOn: true }, choices, probe(), null, 'ready')).toMatchObject({ fastCutAllowed: false, copying: false })
    expect(optimizePlan({ ...cut, cutParts: [...cut.cutParts, { start: '2:00', end: '' }] }, choices, probe(), null, 'ready')).toMatchObject({
      cutCount: 2,
      fastCutAllowed: false
    })
    expect(optimizePlan({ ...cut, force: true }, choices, probe({ codec: 'hevc' }), null, 'ready').fastCutAllowed).toBe(false)
  })

  it('checks the cut ranges', () => {
    const bad = { ...form, cutOn: true, cutParts: [{ start: '1:00', end: '0:30' }] }
    expect(optimizePlan(bad, choices, probe(), status(['libx265']), 'ready')).toMatchObject({ cutValid: false, canStart: false })
    expect(optimizePlan({ ...bad, cutParts: [{ start: 'x', end: '1:00' }] }, choices, probe(), null, 'ready').cutValid).toBe(false)
    expect(optimizePlan({ ...bad, cutParts: [{ start: '0:10', end: '0:50' }] }, choices, probe(), null, 'ready').cutValid).toBe(true)
    expect(optimizePlan({ ...bad, cutParts: [{ start: '0:10', end: '9:00' }] }, choices, probe(), null, 'ready').cutValid).toBe(true)
  })

  it('offers only frame rates the video can be lowered to', () => {
    const plan = optimizePlan({ ...form, fpsOn: true }, choices, probe({ fps: 60 }), status(['libx265']), 'ready')
    expect(plan.fpsChoices.length).toBeGreaterThan(0)
    expect(plan.fpsChoices.every((n) => n < 60)).toBe(true)
    expect(plan).toMatchObject({ fpsCanLower: true, fpsActive: true, fpsShown: '30', fpsValue: 30 })
    const slow = optimizePlan({ ...form, fpsOn: true }, choices, probe({ fps: 1 }), status(['libx265']), 'ready')
    expect(slow).toMatchObject({ fpsCanLower: false, fpsActive: false, fpsChoices: [] })
  })

  it('shows a custom frame rate and rejects a value that does not lower it', () => {
    const custom = { ...form, fpsOn: true, fpsPick: 'custom', fpsText: '45' }
    expect(optimizePlan(custom, choices, probe({ fps: 60 }), null, 'ready')).toMatchObject({ fpsShown: 'custom', fpsValue: 45, fpsValid: true, canStart: true })
    const tooHigh = optimizePlan({ ...custom, fpsText: '120' }, choices, probe({ fps: 60 }), null, 'ready')
    expect(tooHigh).toMatchObject({ fpsValid: false, fpsActive: false, canStart: false })
  })

  it('has no values without a probe', () => {
    const plan = optimizePlan(form, [], null, null, 'loading')
    expect(plan).toMatchObject({ info: undefined, hevc: false, outSize: null, cutValid: false, fpsChoices: [], canStart: false })
  })
})
