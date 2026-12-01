import { describe, expect, it } from 'vitest'
import { sceneUsesHdr, sceneUsesSpatialSound } from './hdr'

describe('sceneUsesHdr', () => {
  it('needs both bloom and hdr', () => {
    expect(sceneUsesHdr({ general: { hdr: true, bloom: true } }, {})).toBe(true)
    expect(sceneUsesHdr({ general: { hdr: true, bloom: false } }, {})).toBe(false)
    expect(sceneUsesHdr({ general: { bloom: true } }, {})).toBe(false)
  })

  it('resolves user property bindings', () => {
    const scene = { general: { hdr: true, bloom: { user: 'hdr', value: true } } }
    expect(sceneUsesHdr(scene, {})).toBe(true)
    expect(sceneUsesHdr(scene, { hdr: { value: false } })).toBe(false)
  })
})

describe('sceneUsesSpatialSound', () => {
  it('needs a sound object with spatialization on', () => {
    expect(sceneUsesSpatialSound({ objects: [{ sound: ['a.wav'], spatialization: true }] }, {})).toBe(true)
    expect(sceneUsesSpatialSound({ objects: [{ sound: ['a.wav'] }] }, {})).toBe(false)
    expect(sceneUsesSpatialSound({ objects: [{ image: 'x.json', spatialization: true }] }, {})).toBe(false)
    expect(sceneUsesSpatialSound({ objects: [{ sound: [], spatialization: true }] }, {})).toBe(false)
    expect(sceneUsesSpatialSound({}, {})).toBe(false)
  })

  it('resolves user property bindings', () => {
    const scene = { objects: [{ sound: ['a.wav'], spatialization: { user: 'positional', value: true } }] }
    expect(sceneUsesSpatialSound(scene, {})).toBe(true)
    expect(sceneUsesSpatialSound(scene, { positional: { value: false } })).toBe(false)
  })
})
