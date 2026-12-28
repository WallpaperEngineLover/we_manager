import { describe, expect, it } from 'vitest'
import { featureTagsOf, type WallpaperFiles } from './workshop-features'
import { draftFrom, tagsFor } from './workshop-publish'

const folder = (files: Record<string, unknown>): WallpaperFiles => ({
  read: (name) => (name in files ? (typeof files[name] === 'string' ? (files[name] as string) : JSON.stringify(files[name])) : null),
  names: () => Object.keys(files)
})

const scene = (extra: Record<string, unknown> = {}, general: Record<string, unknown> = {}) => ({
  general: { bloom: false, ...general },
  objects: [],
  ...extra
})

describe('featureTagsOf', () => {
  it('takes audio and video texture support from project.json', () => {
    const project = { type: 'scene', file: 'scene.json', general: { supportsaudioprocessing: true, supportsvideoflags: 3 } }
    expect(featureTagsOf(project, folder({ 'scene.json': scene() }), 'scene.json')).toEqual(['Audio responsive', 'Video Texture'])
    expect(featureTagsOf({ type: 'scene', general: { supportsvideoflags: 2 } }, folder({ 'scene.json': scene() }), 'scene.json')).toEqual([])
  })

  it('is customizable when a video or web page has a property besides the scheme colour', () => {
    expect(featureTagsOf({ type: 'video', general: { properties: { schemecolor: {} } } }, folder({}), 'x')).toEqual([])
    expect(featureTagsOf({ type: 'web', general: { properties: { schemecolor: {}, speed: {} } } }, folder({}), 'x')).toEqual(['Customizable'])
  })

  it('is customizable when a scene binds a property its project.json declares', () => {
    const project = { type: 'scene', file: 'scene.json', general: { properties: { tint: { type: 'color' }, unused: {} } } }
    const bound = scene({ objects: [{ id: 1, color: { user: 'tint', value: '1 1 1' } }] })
    expect(featureTagsOf(project, folder({ 'scene.json': bound }), 'scene.json')).toEqual(['Customizable'])
    expect(featureTagsOf(project, folder({ 'scene.json': scene() }), 'scene.json')).toEqual([])
    expect(featureTagsOf(project, folder({ 'scene.json': scene({ objects: [{ color: { user: 'other' } }] }) }), 'scene.json')).toEqual([])
  })

  it('finds HDR, puppets, 3D models and media textures in a scene', () => {
    const project = { type: 'scene', file: 'scene.json', general: {} }
    const files = folder({
      'scene.json': scene({ objects: [{ image: 'models/a.json' }, { model: 'models/b.json' }] }, { bloom: true, hdr: true }),
      'models/a.json': { material: 'materials/a.json', puppet: 'models/a_puppet.mdl' },
      'materials/a.json': { passes: [{ textures: ['$mediaThumbnail'] }] }
    })
    expect(featureTagsOf(project, files, 'scene.json')).toEqual(['HDR', 'Puppet Warp', 'Media Integration', '3D'])
    const plain = folder({ 'scene.json': scene({ objects: [{ image: 'models/a.json' }] }, { bloom: true, hdr: false }), 'models/a.json': { material: 'm.json' } })
    expect(featureTagsOf(project, plain, 'scene.json')).toEqual([])
  })

  it('finds HDR behind user properties, by the value they start with', () => {
    const project = (value: boolean) => ({ type: 'scene', general: { properties: { glow: { type: 'bool', value } } } })
    const files = folder({ 'scene.json': scene({}, { bloom: { user: 'glow', value: true }, hdr: { user: 'gone', value: true } }) })
    expect(featureTagsOf(project(true), files, 'scene.json')).toEqual(['Customizable', 'HDR'])
    expect(featureTagsOf(project(false), files, 'scene.json')).toEqual(['Customizable'])
  })

  it('adds User Shortcut for a used usershortcut property and a script that opens it', () => {
    const project = { type: 'scene', file: 'scene.json', general: { properties: { open: { type: 'usershortcut' } } } }
    const withScript = scene({
      objects: [{ visible: { user: 'open', value: true }, script: 'engine.openUserShortcut(1)' }]
    })
    expect(featureTagsOf(project, folder({ 'scene.json': withScript }), 'scene.json')).toEqual(['Customizable', 'User Shortcut'])
    const noScript = scene({ objects: [{ visible: { user: 'open', value: true } }] })
    expect(featureTagsOf(project, folder({ 'scene.json': noScript }), 'scene.json')).toEqual(['Customizable'])
  })

  it('reaches the tag list after the resolution and before the genres, once each', () => {
    const draft = draftFrom({
      project: { title: 't', type: 'scene', contentrating: 'Everyone', tags: ['Anime', 'HDR'] },
      files: [],
      sizes: {},
      insideWorkshopContent: false,
      features: ['HDR', 'Puppet Warp']
    })
    expect(tagsFor(draft)).toEqual(['Scene', 'Everyone', 'Dynamic resolution', 'HDR', 'Puppet Warp', 'Anime'])
  })

  it('gives an asset no feature tags', () => {
    const draft = draftFrom({
      project: { title: 'a', category: 'Asset' },
      files: [],
      sizes: {},
      insideWorkshopContent: false,
      features: ['HDR']
    })
    expect(draft.features).toEqual([])
  })
})
