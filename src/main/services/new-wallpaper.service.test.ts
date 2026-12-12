import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExtraLibrary, WallpaperMeta } from '@shared/types'
import type { NewWallpaperRequest } from '@shared/newWallpaper'
import { jpegBytes, pngBytes } from '../test-utils/pictures'

const m = vi.hoisted(() => ({
  root: '',
  libraries: [] as ExtraLibrary[],
  backup: null as string | null,
  ffmpeg: true,
  jpegSize: 100,
  capture: vi.fn<(dir: string, options: unknown, out: string) => Promise<void>>(),
  imported: vi.fn<(folder: string) => Promise<WallpaperMeta | null>>(),
  restart: vi.fn<() => void>(),
  run: vi.fn<(source: string, tool: string, args: string[]) => Promise<string>>()
}))

vi.mock('electron', () => {
  const image = (width: number, height: number): unknown => ({
    isEmpty: () => false,
    getSize: () => ({ width, height }),
    crop: (rect: { width: number; height: number }) => image(rect.width, rect.height),
    resize: (to: { width: number }) => image(to.width, to.width),
    toJPEG: () => Buffer.alloc(m.jpegSize, 1)
  })
  return { nativeImage: { createFromBuffer: () => image(640, 480) } }
})
vi.mock('./config.service', () => ({
  getExtraLibraries: () => m.libraries,
  setExtraLibraries: (next: ExtraLibrary[]) => { m.libraries = next },
  getConfiguredBackupPath: () => m.backup
}))
vi.mock('./library.service', () => ({ importLocalWallpaper: (folder: string) => m.imported(folder) }))
vi.mock('./lwe-launch', () => ({ captureLweScreenshot: (...a: Parameters<typeof m.capture>) => m.capture(...a) }))
vi.mock('./wallpaper.service', () => ({ lweOptionsFor: () => Promise.resolve({}) }))
vi.mock('./watcher.service', () => ({ restartWatcher: () => m.restart() }))
vi.mock('./video-ffmpeg', () => ({ ffprobeSource: () => (m.ffmpeg ? 'system' : undefined), run: (...a: Parameters<typeof m.run>) => m.run(...a) }))
vi.mock('./video-probe', () => ({
  isSteamManagedPath: (dir: string) => dir.includes('steamapps/workshop'),
  probeFile: () => Promise.resolve({ width: 1920, height: 1080, duration: 30 })
}))
vi.mock('../utils/paths', () => ({ getPreviewCachePath: () => path.join(m.root, 'cache') }))
vi.mock('../utils/xdg', () => ({ dataHome: () => path.join(m.root, 'data') }))
vi.mock('../i18n', () => ({ t: (key: string) => key }))

const svc = await import('./new-wallpaper.service')
const { inspectPublishFolder } = await import('./workshop-publish')
const { readPkgEntry } = await import('../utils/pkg')

const file = (name: string, data: Buffer | string = 'bytes'): string => {
  const full = path.join(m.root, name)
  fs.writeFileSync(full, data)
  return full
}

const staged = (): string[] => {
  const dir = path.join(m.root, 'cache', 'new-wallpaper')
  return fs.existsSync(dir) ? fs.readdirSync(dir) : []
}

const request = (token: string, patch: Partial<NewWallpaperRequest> = {}): NewWallpaperRequest => ({
  token,
  title: 'My picture',
  description: 'about it',
  genres: ['Anime', 'Anime', 'Video'],
  rating: 'everyone',
  schemeColor: '#000000',
  libraryPath: path.join(m.root, 'library'),
  ...patch
})

const readProject = (folder: string) => JSON.parse(fs.readFileSync(path.join(folder, 'project.json'), 'utf8')) as Record<string, unknown>

async function publishable(folder: string, video?: { width: number; height: number }) {
  return inspectPublishFolder(folder, {
    uploader: { createItem: () => Promise.reject(new Error('no Steam')), updateItem: () => Promise.reject(new Error('no Steam')) },
    probeVideo: () => Promise.resolve(video ?? null)
  })
}

beforeEach(() => {
  m.root = fs.mkdtempSync(path.join(os.tmpdir(), 'newwp-'))
  m.libraries = []
  m.backup = null
  m.ffmpeg = true
  m.jpegSize = 100
  m.capture.mockReset().mockImplementation(async (_d, _o, out) => { fs.writeFileSync(out, 'shot') })
  m.imported.mockReset().mockImplementation(async (folder) => ({ id: path.basename(folder) }) as WallpaperMeta)
  m.restart.mockReset()
  m.run.mockReset().mockImplementation(async (_s, _t, args) => {
    fs.writeFileSync(args.at(-1)!, pngBytes(320, 240))
    return ''
  })
})

describe('a picture', () => {
  it('becomes a scene the library takes and the Workshop accepts', async () => {
    const source = file('Sunset_over_sea.png', pngBytes(2560, 1440))
    const draft = await svc.draftWallpaper(source)
    expect(draft).toMatchObject({ kind: 'image', suggestedTitle: 'Sunset over sea', width: 2560, height: 1440 })
    expect(fs.existsSync(draft.preview!)).toBe(true)

    const result = await svc.createWallpaper(request(draft.token))

    if (!result.ok) throw new Error(result.error)
    expect(fs.readdirSync(result.folder).sort()).toEqual(['preview.jpg', 'project.json', 'scene.pkg'])
    expect(readProject(result.folder)).toMatchObject({ title: 'My picture', type: 'scene', file: 'scene.json', contentrating: 'Everyone', tags: ['Anime'] })
    const scene = JSON.parse((await readPkgEntry(path.join(result.folder, 'scene.pkg'), 'scene.json'))!.toString()) as Record<string, unknown>
    expect(scene.general).toMatchObject({ orthogonalprojection: { width: 2560, height: 1440 }, bloom: false })
    const texture = await readPkgEntry(path.join(result.folder, 'scene.pkg'), 'materials/picture.tex')
    expect(texture!.subarray(-fs.statSync(source).size).equals(fs.readFileSync(source))).toBe(true)

    const inspection = await publishable(result.folder)
    expect(inspection.problems).toEqual([])
    expect(inspection.tags).toEqual(['Scene', 'Everyone', '2560 x 1440', 'Anime'])
  })

  it('keeps its converted picture when the preview has to be converted too', async () => {
    const draft = await svc.draftWallpaper(file('photo.webp'))
    m.run.mockImplementation(async (_s, _t, args) => {
      fs.writeFileSync(args.at(-1)!, pngBytes(64, 64))
      return ''
    })
    await svc.choosePreview(draft.token, file('thumb.png'))

    const result = await svc.createWallpaper(request(draft.token))

    if (!result.ok) throw new Error(result.error)
    const texture = await readPkgEntry(path.join(result.folder, 'scene.pkg'), 'materials/picture.tex')
    expect(texture!.includes(pngBytes(320, 240))).toBe(true)
  })

  it('adds the folder to the libraries once and clears its staging', async () => {
    const source = file('a.jpg', jpegBytes(100, 100))
    for (let round = 0; round < 2; round++) {
      const draft = await svc.draftWallpaper(source)
      await svc.createWallpaper(request(draft.token, { title: `n${round}`, libraryPath: svc.defaultNewLibrary() }))
    }
    expect(m.libraries).toEqual([{ path: svc.defaultNewLibrary(), name: 'create.libraryName' }])
    expect(m.restart).toHaveBeenCalledTimes(1)
    expect(staged()).toEqual([])
  })

  it('is refused when it is larger than a texture can be', async () => {
    await expect(svc.draftWallpaper(file('huge.png', pngBytes(20000, 10)))).rejects.toThrow('create.errImageSize')
    expect(staged()).toEqual([])
  })
})

describe('a wallpaper the library did not take', () => {
  it('leaves no folder behind, the next try makes the only one', async () => {
    const draft = await svc.draftWallpaper(file('clip.mp4'))
    m.imported.mockRejectedValueOnce(new Error('store is read only'))
    expect(await svc.createWallpaper(request(draft.token))).toEqual({ ok: false, error: 'store is read only' })
    expect(fs.readdirSync(path.join(m.root, 'library'))).toEqual([])

    const result = await svc.createWallpaper(request(draft.token))

    if (!result.ok) throw new Error(result.error)
    expect(fs.readdirSync(path.join(m.root, 'library'))).toEqual([path.basename(result.folder)])
  })
})

describe('a video', () => {
  it('is copied next to its project.json and preview', async () => {
    const source = file('clip.mp4')
    const draft = await svc.draftWallpaper(source)
    expect(draft).toMatchObject({ kind: 'video', width: 1920, height: 1080 })

    const result = await svc.createWallpaper(request(draft.token))

    if (!result.ok) throw new Error(result.error)
    expect(fs.readFileSync(path.join(result.folder, 'clip.mp4'), 'utf8')).toBe('bytes')
    expect(fs.existsSync(source)).toBe(true)
    expect(readProject(result.folder)).toMatchObject({ type: 'video', file: 'clip.mp4', preview: 'preview.jpg' })
    const inspection = await publishable(result.folder, { width: 1920, height: 1080 })
    expect(inspection.canPublish).toBe(true)
    expect(inspection.tags).toContain('Video')
  })

  it('without ffmpeg needs a preview from the user or the engine', async () => {
    m.ffmpeg = false
    const draft = await svc.draftWallpaper(file('clip.mp4'))
    expect(draft.preview).toBeNull()
    expect(await svc.createWallpaper(request(draft.token))).toEqual({ ok: false, error: 'create.errNoPreview' })
    expect(fs.readdirSync(path.join(m.root, 'library'))).toEqual([])

    const picture = file('mine.gif', 'GIF89a')
    expect(await svc.choosePreview(draft.token, picture)).toMatch(/preview-1\.gif$/)
    const result = await svc.createWallpaper(request(draft.token))
    if (!result.ok) throw new Error(result.error)
    expect(readProject(result.folder).preview).toBe('preview.gif')
  })

  it('is captured by the engine from a staged folder with the video itself in it', async () => {
    const source = file('clip.mp4')
    const draft = await svc.draftWallpaper(source)
    let seen = ''
    m.capture.mockImplementation(async (dir, _o, out) => {
      const video = path.join(dir, 'clip.mp4')
      // not a symlink, the engine refuses one that leaves the folder
      expect(fs.lstatSync(video).isFile()).toBe(true)
      seen = readProject(dir).type as string
      fs.writeFileSync(out, 'shot')
    })

    const preview = await svc.capturePreview(draft.token)

    expect(seen).toBe('video')
    expect(preview).not.toBe(draft.preview)
    expect(fs.existsSync(draft.preview!)).toBe(false)
    expect(fs.existsSync(path.join(path.dirname(preview), 'capture'))).toBe(false)
    expect(fs.existsSync(source)).toBe(true)
  })
})

describe('refusals', () => {
  it('takes only videos and pictures that are files', async () => {
    await expect(svc.draftWallpaper(file('notes.txt'))).rejects.toThrow('create.errType')
    await expect(svc.draftWallpaper('relative.mp4')).rejects.toThrow('create.errType')
    fs.mkdirSync(path.join(m.root, 'folder.mp4'))
    await expect(svc.draftWallpaper(path.join(m.root, 'folder.mp4'))).rejects.toThrow('create.errType')
  })

  it('does not write into Steam folders, the backup, the home folder or a relative path', async () => {
    m.backup = path.join(m.root, 'backup')
    const draft = await svc.draftWallpaper(file('a.png', pngBytes(10, 10)))
    const refused = async (libraryPath: string) => svc.createWallpaper(request(draft.token, { libraryPath }))
    expect(await refused('/x/steamapps/workshop/content/431960')).toEqual({ ok: false, error: 'create.errLibrarySteam' })
    expect(await refused(path.join(m.backup, 'deeper'))).toEqual({ ok: false, error: 'create.errLibraryBackup' })
    expect(await refused(os.homedir())).toEqual({ ok: false, error: 'create.errLibrary' })
    expect(await refused('')).toEqual({ ok: false, error: 'create.errLibrary' })
    expect(await refused('relative')).toEqual({ ok: false, error: 'create.errLibrary' })
  })

  it('needs a title, and a draft that was not discarded', async () => {
    const draft = await svc.draftWallpaper(file('a.png', pngBytes(10, 10)))
    expect(await svc.createWallpaper(request(draft.token, { title: '  ' }))).toMatchObject({ ok: false })
    svc.discardDraft(draft.token)
    expect(staged()).toEqual([])
    expect(await svc.createWallpaper(request(draft.token))).toEqual({ ok: false, error: 'create.errGone' })
  })

  it('makes one wallpaper when asked twice at once', async () => {
    const draft = await svc.draftWallpaper(file('a.png', pngBytes(10, 10)))
    const [first, second] = await Promise.all([svc.createWallpaper(request(draft.token)), svc.createWallpaper(request(draft.token))])
    expect(first.ok).toBe(true)
    expect(second).toEqual({ ok: false, error: 'create.errBusy' })
    expect(fs.readdirSync(path.join(m.root, 'library'))).toHaveLength(1)
  })

  it('leaves nothing behind when writing fails', async () => {
    const source = file('clip.mp4')
    const draft = await svc.draftWallpaper(source)
    fs.rmSync(source)
    expect(await svc.createWallpaper(request(draft.token))).toMatchObject({ ok: false })
    expect(fs.readdirSync(path.join(m.root, 'library'))).toEqual([])
  })
})
