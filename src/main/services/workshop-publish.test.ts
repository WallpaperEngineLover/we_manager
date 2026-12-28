import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import type { PublishRequest } from '@shared/workshop-publish'
import { inspectPublishFolder, publishFolder, type PublishDeps } from './workshop-publish'
import { parseProjectText } from '../utils/projectJson'

function makePkg(files: Record<string, string>): Buffer {
  const str = (text: string): Buffer => {
    const body = Buffer.from(text)
    const length = Buffer.alloc(4)
    length.writeUInt32LE(body.length)
    return Buffer.concat([length, body])
  }
  const u32 = (value: number): Buffer => {
    const out = Buffer.alloc(4)
    out.writeUInt32LE(value)
    return out
  }
  let offset = 0
  const entries: Buffer[] = []
  const data: Buffer[] = []
  for (const [name, content] of Object.entries(files)) {
    const body = Buffer.from(content)
    entries.push(Buffer.concat([str(name), u32(offset), u32(body.length)]))
    data.push(body)
    offset += body.length
  }
  return Buffer.concat([str('PKGV0024'), u32(entries.length), ...entries, ...data])
}

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function videoFolder(project: Record<string, unknown> = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'publish-'))
  dirs.push(dir)
  fs.writeFileSync(path.join(dir, 'clip.mp4'), 'video bytes')
  fs.writeFileSync(path.join(dir, 'preview.jpg'), 'jpg bytes')
  fs.writeFileSync(
    path.join(dir, 'project.json'),
    JSON.stringify({ title: 'My clip', type: 'video', file: 'clip.mp4', preview: 'preview.jpg', contentrating: 'Everyone', tags: ['Anime'], ...project })
  )
  return dir
}

interface Calls {
  created: number
  updated: { id: bigint; details: Record<string, unknown> }[]
}

function fakeSteam(over: { failUpdate?: boolean; agreement?: boolean; owner?: 'own' | 'other' | 'gone' | null; visibility?: PublishRequest['visibility'] } = {}): { deps: PublishDeps; calls: Calls } {
  const calls: Calls = { created: 0, updated: [] }
  const deps: PublishDeps = {
    probeVideo: async () => ({ width: 1920, height: 1080 }),
    earlierItem: async () => ({ owner: over.owner === undefined ? 'own' : over.owner, visibility: over.visibility }),
    uploader: {
      createItem: async () => {
        calls.created++
        return { itemId: 987654321n, needsToAcceptAgreement: over.agreement ?? false }
      },
      updateItem: async (id, onProgress, details) => {
        if (over.failUpdate) throw new Error('Steam said no')
        onProgress({ stage: 'content', done: 5, total: 10 })
        calls.updated.push({ id, details })
        return { itemId: id, needsToAcceptAgreement: false }
      }
    }
  }
  return { deps, calls }
}

const request = (folder: string, over: Partial<PublishRequest> = {}): PublishRequest => ({
  folder,
  title: 'My clip',
  description: 'about it',
  genres: ['Anime', 'Relaxing'],
  rating: 'Everyone',
  resolution: '1920 x 1080',
  visibility: 'private',
  changeNote: 'first version',
  ...over
})

describe('workshop publish service', () => {
  it('reads project.json with a BOM and trailing commas', () => {
    expect(parseProjectText('﻿{"a": 1,}')).toEqual({ a: 1 })
    expect(parseProjectText('{"a": [1, 2,],}')).toEqual({ a: [1, 2] })
    expect(parseProjectText('nope')).toBeNull()
    expect(parseProjectText('[1]')).toBeNull()
  })

  it('inspects a video folder with its size from the probe', async () => {
    const { deps } = fakeSteam()
    const result = await inspectPublishFolder(videoFolder(), deps)
    expect(result.canPublish).toBe(true)
    expect(result.draft.resolution).toBe('1920 x 1080')
    expect(result.tags).toEqual(['Video', 'Everyone', '1920 x 1080', 'Anime'])
  })

  it('finds a scene inside its scene.pkg, with its size', async () => {
    const { deps } = fakeSteam()
    const folder = videoFolder({ type: 'scene', file: 'scene.json', tags: [] })
    fs.rmSync(path.join(folder, 'clip.mp4'))
    const scene = '{"general":{"orthogonalprojection":{"width":2560,"height":1440}}}'
    fs.writeFileSync(path.join(folder, 'scene.pkg'), makePkg({ 'scene.json': scene }))
    const found = await inspectPublishFolder(folder, deps)
    expect(found.problems.map((p) => p.code)).toEqual(['no-genre'])
    expect(found.draft.resolution).toBe('2560 x 1440')
    expect(found.tags).toEqual(['Scene', 'Everyone', '2560 x 1440'])
    fs.writeFileSync(path.join(folder, 'scene.pkg'), makePkg({ 'other.json': '{}' }))
    expect((await inspectPublishFolder(folder, deps)).problems.map((p) => p.code)).toContain('file-missing')
  })

  it('takes a web wallpaper: a page with its files, no size to tell, so a dynamic resolution', async () => {
    const { deps } = fakeSteam()
    const folder = videoFolder({ type: 'Web', file: 'index.html', tags: ['Abstract'] })
    fs.rmSync(path.join(folder, 'clip.mp4'))
    fs.writeFileSync(path.join(folder, 'index.html'), '<html></html>')
    fs.mkdirSync(path.join(folder, 'js'))
    fs.writeFileSync(path.join(folder, 'js', 'app.js'), '1')
    const found = await inspectPublishFolder(folder, deps)
    expect(found.problems.filter((p) => p.level === 'error')).toEqual([])
    expect(found.draft.type).toBe('Web')
    expect(found.tags).toEqual(['Web', 'Everyone', 'Dynamic resolution', 'Abstract'])
  })

  it('refuses a folder that is not one, or a Workshop download', async () => {
    const { deps } = fakeSteam()
    expect((await inspectPublishFolder('/nonexistent/folder', deps)).canPublish).toBe(false)
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'publish-'))
    dirs.push(root)
    const inside = path.join(root, 'steamapps', 'workshop', 'content', '431960', '123')
    fs.mkdirSync(inside, { recursive: true })
    fs.writeFileSync(path.join(inside, 'project.json'), '{"title":"x","type":"video","file":"c.mp4","preview":"p.jpg"}')
    fs.writeFileSync(path.join(inside, 'c.mp4'), 'x')
    fs.writeFileSync(path.join(inside, 'p.jpg'), 'x')
    const result = await inspectPublishFolder(inside, deps)
    expect(result.problems.map((p) => p.code)).toContain('inside-workshop')
    expect(result.canPublish).toBe(false)
  })

  it('publishes a folder without a title in project.json when the form has one', async () => {
    const { deps, calls } = fakeSteam()
    const folder = videoFolder({ title: undefined })
    expect((await inspectPublishFolder(folder, deps)).canPublish).toBe(true)
    expect((await publishFolder(request(folder, { title: '' }), deps)).ok).toBe(false)
    expect(calls.created).toBe(0)
    const result = await publishFolder(request(folder, { title: 'Named in the window' }), deps)
    expect(result.ok).toBe(true)
    expect(calls.updated[0].details.title).toBe('Named in the window')
  })

  it('leaves the reserved tags out of the genres it uploads', async () => {
    const { deps, calls } = fakeSteam()
    const folder = videoFolder()
    await publishFolder(request(folder, { genres: ['Anime', 'Mature', 'Scene', 'Relaxing'] }), deps)
    expect(calls.updated[0].details.tags).toEqual(['Video', 'Everyone', '1920 x 1080', 'Anime', 'Relaxing'])
  })

  it('creates the item, uploads the folder and remembers the id', async () => {
    const { deps, calls } = fakeSteam({ agreement: true })
    const folder = videoFolder()
    const result = await publishFolder(request(folder), deps)
    expect(result).toEqual({ ok: true, itemId: '987654321', needsAgreement: true })
    expect(calls.created).toBe(1)
    const sent = calls.updated[0]
    expect(sent.id).toBe(987654321n)
    expect(sent.details).toMatchObject({
      title: 'My clip',
      contentPath: fs.realpathSync(folder),
      previewPath: path.join(fs.realpathSync(folder), 'preview.jpg'),
      tags: ['Video', 'Everyone', '1920 x 1080', 'Anime', 'Relaxing'],
      visibility: 2,
      changeNote: 'first version'
    })
    const saved = JSON.parse(fs.readFileSync(path.join(folder, 'project.json'), 'utf8'))
    expect(saved.workshopid).toBe('987654321')
    expect(saved.workshopurl).toBe('steam://url/CommunityFilePage/987654321')
    expect(saved.title).toBe('My clip')
  })

  it('passes the upload progress on', async () => {
    const { deps } = fakeSteam()
    const seen: unknown[] = []
    await publishFolder(request(videoFolder()), deps, (progress) => seen.push(progress))
    expect(seen).toEqual([{ stage: 'content', done: 5, total: 10 }])
  })

  it('updates the same item the next time instead of creating another', async () => {
    const { deps, calls } = fakeSteam()
    const folder = videoFolder()
    await publishFolder(request(folder), deps)
    await publishFolder(request(folder, { changeNote: 'second' }), deps)
    expect(calls.created).toBe(1)
    expect(calls.updated.map((u) => u.id)).toEqual([987654321n, 987654321n])
    expect(calls.updated[1].details.changeNote).toBe('second')
  })

  it('updates the item of an id that is written as a number', async () => {
    const { deps, calls } = fakeSteam()
    const folder = videoFolder({ workshopid: 2813458732 })
    expect((await inspectPublishFolder(folder, deps)).idOwner).toBe('own')
    await publishFolder(request(folder), deps)
    expect(calls.created).toBe(0)
    expect(calls.updated[0].id).toBe(2813458732n)
  })

  it('publishes files that project.json spells in another case', async () => {
    const { deps, calls } = fakeSteam()
    const folder = videoFolder({ file: 'Clip.mp4', preview: 'Preview.JPG' })
    const probed: string[] = []
    deps.probeVideo = async (file) => {
      probed.push(path.basename(file))
      return { width: 1920, height: 1080 }
    }
    expect((await publishFolder(request(folder), deps)).ok).toBe(true)
    expect(calls.updated[0].details.previewPath).toBe(path.join(fs.realpathSync(folder), 'preview.jpg'))
    expect(probed).toEqual(['clip.mp4'])

    const scene = videoFolder({ type: 'scene', file: 'Scene.json' })
    fs.writeFileSync(path.join(scene, 'scene.pkg'), makePkg({ 'scene.json': '{"general":{"bloom":true,"hdr":true,"orthogonalprojection":{"width":2560,"height":1440}}}' }))
    expect((await inspectPublishFolder(scene, deps)).tags).toEqual(['Scene', 'Everyone', '2560 x 1440', 'HDR', 'Anime'])
  })

  it('makes a new item when the id in project.json is somebody else\'s', async () => {
    const { deps, calls } = fakeSteam({ owner: 'other' })
    const folder = videoFolder({ workshopid: '555', workshopurl: 'steam://url/CommunityFilePage/555' })
    expect((await publishFolder(request(folder), deps)).itemId).toBe('987654321')
    expect(calls.created).toBe(1)
    expect(calls.updated[0].id).toBe(987654321n)
    expect(JSON.parse(fs.readFileSync(path.join(folder, 'project.json'), 'utf8')).workshopid).toBe('987654321')
  })

  it('tells in the inspection whose item the id is', async () => {
    const codes = async (owner: 'own' | 'other' | 'gone' | null): Promise<string[]> =>
      (await inspectPublishFolder(videoFolder({ workshopid: '555' }), fakeSteam({ owner }).deps)).problems.map((p) => p.code).filter((c) => c.endsWith('-id'))
    expect(await codes('other')).toEqual(['foreign-id'])
    expect(await codes('gone')).toEqual(['gone-id'])
    expect(await codes('own')).toEqual(['has-id'])
    expect(await codes(null)).toEqual(['has-id'])
  })

  it('makes a new item for an id that is gone', async () => {
    const { deps, calls } = fakeSteam({ owner: 'gone' })
    await publishFolder(request(videoFolder({ workshopid: '555' })), deps)
    expect(calls.created).toBe(1)
  })

  it('updates the item when Steam cannot say who made it', async () => {
    const { deps, calls } = fakeSteam({ owner: null })
    await publishFolder(request(videoFolder({ workshopid: '555' })), deps)
    expect(calls.created).toBe(0)
    expect(calls.updated[0].id).toBe(555n)
  })

  it('keeps the id when the upload fails, so a retry updates it', async () => {
    const failing = fakeSteam({ failUpdate: true })
    const folder = videoFolder()
    const result = await publishFolder(request(folder), failing.deps)
    expect(result).toEqual({ ok: false, itemId: '987654321', error: 'Steam said no' })
    expect(JSON.parse(fs.readFileSync(path.join(folder, 'project.json'), 'utf8')).workshopid).toBe('987654321')
    const retry = fakeSteam()
    expect((await publishFolder(request(folder), retry.deps)).ok).toBe(true)
    expect(retry.calls.created).toBe(0)
  })

  it('tells who may see the earlier item, and leaves that alone in an update that does not say', async () => {
    const { deps, calls } = fakeSteam({ visibility: 'public' })
    const folder = videoFolder({ workshopid: '555' })
    expect((await inspectPublishFolder(folder, deps)).visibility).toBe('public')
    await publishFolder(request(folder, { visibility: undefined }), deps)
    expect(calls.updated[0].details.visibility).toBeUndefined()
    await publishFolder(request(folder, { visibility: 'public' }), deps)
    expect(calls.updated[1].details.visibility).toBe(0)
    await publishFolder(request(videoFolder(), { visibility: undefined }), deps)
    expect(calls.updated[2].details.visibility).toBe(2)
  })

  it('cuts a change note by bytes and never inside a character', async () => {
    const { deps, calls } = fakeSteam()
    await publishFolder(request(videoFolder(), { changeNote: `a${'ж'.repeat(5000)}` }), deps)
    expect(calls.updated[0].details.changeNote).toBe(`a${'ж'.repeat(3999)}`)
  })

  it('finds a scene in a package named after its file, or gifscene.pkg', async () => {
    const scene = JSON.stringify({ general: { orthogonalprojection: { width: 1920, height: 1080 } } })
    for (const [pkg, file] of [['gifscene.pkg', 'gifscene.json'], ['audiophile.pkg', 'audiophile.json'], ['gifscene.pkg', 'scene.json']]) {
      const folder = videoFolder({ type: 'scene', file })
      fs.writeFileSync(path.join(folder, pkg), makePkg({ [file]: scene }))
      const found = await inspectPublishFolder(folder, fakeSteam().deps)
      expect(found.canPublish).toBe(true)
      expect(found.draft.resolution).toBe('1920 x 1080')
    }
  })

  it('never calls Steam for a folder with an error', async () => {
    const { deps, calls } = fakeSteam()
    const folder = videoFolder()
    fs.rmSync(path.join(folder, 'preview.jpg'))
    const result = await publishFolder(request(folder), deps)
    expect(result.ok).toBe(false)
    expect(result.error).toContain('preview')
    expect(calls.created).toBe(0)
    expect(calls.updated).toEqual([])
  })

  it('checks the title and description the author typed in the window', async () => {
    const { deps, calls } = fakeSteam()
    const folder = videoFolder()
    expect((await publishFolder(request(folder, { title: ' ' }), deps)).ok).toBe(true)
    expect((await publishFolder(request(folder, { title: 'x'.repeat(129) }), deps)).error).toContain('title')
    expect((await publishFolder(request(folder, { description: 'x'.repeat(8001) }), deps)).error).toContain('description')
    expect(calls.updated).toHaveLength(1)
    expect(calls.updated[0].details.title).toBe('My clip')
  })

  it('does not rewrite a project.json it cannot read strictly', async () => {
    const { deps } = fakeSteam()
    const folder = videoFolder()
    const text = '{"title":"My clip","type":"video","file":"clip.mp4","preview":"preview.jpg",}'
    fs.writeFileSync(path.join(folder, 'project.json'), text)
    expect((await publishFolder(request(folder), deps)).ok).toBe(true)
    expect(fs.readFileSync(path.join(folder, 'project.json'), 'utf8')).toBe(text)
  })

  it('drops tags that could not be sent', async () => {
    const { deps, calls } = fakeSteam()
    await publishFolder(request(videoFolder(), { genres: ['Anime', 'a,b', ' ', 'anime', 'Game'] }), deps)
    expect(calls.updated[0].details.tags).toEqual(['Video', 'Everyone', '1920 x 1080', 'Anime', 'Game'])
  })
  it('sends only known rating and resolution tags and falls back to the folder\'s own', async () => {
    const { deps, calls } = fakeSteam()
    await publishFolder(request(videoFolder(), { rating: 'Everyone, Mature', resolution: 'Made up 1 x 1' }), deps)
    expect(calls.updated[0].details.tags).toEqual(['Video', 'Everyone', '1920 x 1080', 'Anime', 'Relaxing'])
    await publishFolder(request(videoFolder(), { rating: 'mature', resolution: 'ultrawide 2560 x 1080' }), deps)
    expect((calls.updated[1].details.tags as string[]).slice(0, 3)).toEqual(['Video', 'Mature', 'Ultrawide 2560 x 1080'])
  })
  it('answers in the language of the text function', async () => {
    const { deps } = fakeSteam()
    const missing = path.join(os.tmpdir(), 'publish-no-such-folder')
    const result = await publishFolder(request(missing), { ...deps, text: (key) => `<${key}>` })
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/^<publish\.problem\./)
  })
  it('writes the item id into the scripts of an asset item before it is uploaded', async () => {
    const { deps, calls } = fakeSteam({ owner: 'own' })
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'publish-'))
    dirs.push(folder)
    fs.writeFileSync(path.join(folder, 'preview.jpg'), 'jpg bytes')
    fs.writeFileSync(
      path.join(folder, 'project.json'),
      JSON.stringify({ title: 'Bars', category: 'Asset', file: 'script.json', preview: 'preview.jpg', contentrating: 'Everyone', tags: [] })
    )
    fs.writeFileSync(path.join(folder, 'script.json'), JSON.stringify({ script: "'use strict';\nexport let __workshopId = '1';\nlet a = 1;\n", type: 'Vec3' }))
    const result = await publishFolder(request(folder, { title: 'Bars', resolution: '' }), deps)
    expect(result.ok).toBe(true)
    const script = JSON.parse(fs.readFileSync(path.join(folder, 'script.json'), 'utf8')).script as string
    expect(script).toContain(`export let __workshopId = '${calls.updated[0].id}';`)
    expect(script.match(/__workshopId/g)).toHaveLength(1)
    expect(script.startsWith("'use strict';\n// Please note")).toBe(true)
  })
})
