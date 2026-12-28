import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { WallpaperMeta } from '@shared/types'

const h = vi.hoisted(() => ({
  data: { wallpapers: {}, tags: [], folders: [], resolutionsVersion: 0, seen: {}, checkedAt: {} } as Record<string, unknown>,
  thumbs: '',
  workshop: '',
  project: null as Record<string, unknown> | null,
  details: new Map<string, Record<string, unknown>>(),
  forgotten: [] as string[],
  revalidated: [] as string[],
  durations: new Map<string, number>(),
  localId: null as string | null,
  heldBack: false,
  roots: [] as string[]
}))

vi.mock('../utils/safeStore', () => {
  const open = () => ({ path: '/tmp/library.json', get: (k: string) => h.data[k], set: (k: string, v: unknown) => { h.data[k] = v } })
  return { openStore: open, openCacheStore: open }
})
vi.mock('../utils/paths', () => ({ getExtraLibraryRoots: () => h.roots, getThumbnailsPath: () => h.thumbs, getWorkshopPath: () => h.workshop }))
vi.mock('../utils/localLibrary', async (original) => ({
  ...(await original<typeof import('../utils/localLibrary')>()),
  findLocalWallpapers: () => [],
  localWallpaperId: async () => h.localId
}))
vi.mock('../utils/contained', () => ({ containedPath: () => null }))
vi.mock('../utils/projectJson', () => ({ readProjectJsonSync: () => h.project }))
vi.mock('../utils/shaderCache', () => ({ isShaderCache: () => false }))
vi.mock('../utils/collections', () => ({ findAndMutate: () => false }))
vi.mock('../utils/hdr', () => ({ detectFeatures: async () => ({ hdr: false, hrtf: false }) }))
vi.mock('./config.service', () => ({ getSteamIdentity: () => 'wallpaper-engine' }))
vi.mock('./playlist.service', () => ({ cleanupPlaylists: () => undefined }))
vi.mock('./backup.service', () => ({ backupMatchesSource: () => false, hasBackupFiles: () => false }))
vi.mock('./workshop.service', () => ({ getWorkshopDetails: async (ids: string[]) => new Map(ids.filter((i) => h.details.has(i)).map((i) => [i, h.details.get(i)])), getUnavailableWorkshopItems: async () => new Set() }))
vi.mock('../utils/videoDurationCache', () => ({
  cachedDuration: (id: string) => h.durations.get(id),
  cachedCodec: (id: string) => `codec-${id}`,
  forgetDuration: (id: string) => { h.forgotten.push(id) },
  pruneDurations: () => undefined,
  revalidateDuration: async (w: { id: string }) => { h.revalidated.push(w.id); return false },
  fillMissingDurations: async () => false
}))
vi.mock('./steam.service', () => ({ isSteamRunning: () => h.heldBack, getItemDownloadStatus: async () => ({ downloading: false, failed: h.heldBack }), getSubscribedItems: () => [], isItemStuckNeverDownloaded: () => false, downloadItem: () => undefined }))

let lib: typeof import('./library.service')

const wp = (id: string, extra: Partial<WallpaperMeta> = {}): WallpaperMeta =>
  ({ id, title: id, type: 'scene', source: 'workshop', tags: [], categories: [], appliedCount: 0, createdAt: 1, updatedAt: 1, ...extra }) as WallpaperMeta

// in place: the service keeps the map it first read
function seed(...list: WallpaperMeta[]) {
  const target = h.data.wallpapers as Record<string, WallpaperMeta>
  for (const id of Object.keys(target)) delete target[id]
  for (const w of list) target[w.id] = w
}
const stored = () => h.data.wallpapers as Record<string, WallpaperMeta>

beforeEach(async () => {
  vi.resetModules()
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-'))
  h.thumbs = path.join(root, 'thumbs')
  h.workshop = path.join(root, 'ws')
  fs.mkdirSync(h.thumbs)
  fs.mkdirSync(h.workshop)
  h.data = { wallpapers: {}, tags: [], folders: [], resolutionsVersion: 0, seen: {}, checkedAt: {} }
  h.project = null
  h.details = new Map()
  h.forgotten = []
  h.revalidated = []
  h.durations = new Map()
  h.localId = null
  h.heldBack = false
  h.roots = []
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
  lib = await import('./library.service')
})

describe('reading', () => {
  beforeEach(() => {
    seed(
      wp('1', { title: 'Forest Night', type: 'video', contentRating: 'everyone', tags: ['Nature'], categories: ['a'], updatedAt: 5, createdAt: 3, fileSize: 10, appliedCount: 2, lastAppliedAt: 9 }),
      wp('2', { title: 'City', description: 'neon forest', tags: ['Nature', 'Night'], categories: ['b'], updatedAt: 9, createdAt: 1, fileSize: 30, appliedCount: 1 }),
      wp('3', { title: 'Abstract', type: 'web', contentRating: 'mature', updatedAt: 1, createdAt: 2 })
    )
  })

  it('sorts by the update time, newest first, by default', () => {
    expect(lib.getAllWallpapers().map((w) => w.id)).toEqual(['2', '1', '3'])
  })

  it.each([
    [{ sortBy: 'title', sortDir: 'asc' }, ['3', '2', '1']],
    [{ sortBy: 'createdAt', sortDir: 'asc' }, ['2', '3', '1']],
    [{ sortBy: 'fileSize' }, ['2', '1', '3']],
    [{ sortBy: 'appliedCount' }, ['1', '2', '3']],
    [{ sortBy: 'lastApplied' }, ['1', '2', '3']]
  ] as const)('sorts by %j', (filters, order) => {
    expect(lib.getAllWallpapers(filters as never).map((w) => w.id)).toEqual(order)
  })

  it('sorts by the cached duration with unknown ones last', () => {
    h.durations = new Map([['1', 10], ['2', 5]])
    expect(lib.getAllWallpapers({ sortBy: 'duration', sortDir: 'asc' }).map((w) => w.id)).toEqual(['2', '1', '3'])
    expect(lib.getAllWallpapers({ sortBy: 'duration' }).map((w) => w.id)).toEqual(['1', '2', '3'])
  })

  it('filters by type, search text and rating', () => {
    expect(lib.getAllWallpapers({ type: 'video' }).map((w) => w.id)).toEqual(['1'])
    expect(lib.getAllWallpapers({ searchText: 'FOREST' }).map((w) => w.id).sort()).toEqual(['1', '2'])
    expect(lib.getAllWallpapers({ searchText: ' 3 ' }).map((w) => w.id)).toEqual(['3'])
    expect(lib.getAllWallpapers({ contentRating: 'mature' }).map((w) => w.id)).toEqual(['3'])
  })

  it('adds the cached codec to videos only', () => {
    const all = lib.getAllWallpapers()
    expect(all.find((w) => w.id === '1')!.videoCodec).toBe('codec-1')
    expect(all.find((w) => w.id === '2')!.videoCodec).toBeUndefined()
  })

  it('lists the tags in use, once and sorted', () => {
    expect(lib.getDistinctTags()).toEqual(['Nature', 'Night'])
  })
})

describe('changing', () => {
  beforeEach(() => { seed(wp('1', { updatedAt: 7, tags: ['A'] }), wp('2')) })

  it('updates an entry but keeps the workshop update time, and rechecks the video only when the file changed', () => {
    lib.updateWallpaper('1', { title: 'New' })
    expect(stored()['1']).toMatchObject({ title: 'New', updatedAt: 7 })
    expect(h.revalidated).toEqual([])
    lib.updateWallpaper('1', { file: 'x.mp4' })
    expect(h.revalidated).toEqual(['1'])
    expect(() => lib.updateWallpaper('nope', {})).toThrow(/not found/)
  })

  it('counts every launch of a wallpaper, also when two overlap', () => {
    const before = lib.getWallpaper('1')!
    lib.countApplied(before.id)
    lib.countApplied(before.id)
    expect(stored()['1']).toMatchObject({ appliedCount: 2, lastAppliedAt: expect.any(Number) })
  })

  it('removes the engine flags that only make sense globally', () => {
    lib.updateWallpaper('1', { engineFlags: { disableParticles: true, windowed: true } as never })
    expect(stored()['1'].engineFlags).toEqual({ disableParticles: true })
  })

  it('deletes an entry and its own thumbnail, but not a file somewhere else', () => {
    const own = path.join(h.thumbs, 'a.png')
    const foreign = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'foreign-')), 'foreign.png')
    fs.writeFileSync(own, 'x')
    fs.writeFileSync(foreign, 'x')
    seed(wp('1', { customPreview: own }), wp('2', { customPreview: foreign }))
    lib.deleteWallpaper('1')
    lib.deleteWallpaper('2')
    expect(Object.keys(stored())).toEqual([])
    expect(fs.existsSync(own)).toBe(false)
    expect(fs.existsSync(foreign)).toBe(true)
    expect(h.forgotten).toEqual(['1', '2'])
    fs.rmSync(path.dirname(foreign), { recursive: true, force: true })
  })

  it('drops an entry for every reader before the library is written', () => {
    const before = Object.keys(stored()).length
    lib.dropWallpaper('1')
    expect(lib.getWallpaper('1')).toBeNull()
    expect(lib.getAllWallpapers()).toHaveLength(before - 1)
    lib.applyWallpaperChanges({})
    expect(stored()).not.toHaveProperty('1')
  })

  it('applies several changes at once: upserts, patches and deletes', () => {
    lib.applyWallpaperChanges({
      upserts: [wp('3', { title: 'Three' })],
      patches: [{ id: '1', patch: { title: 'One', localPath: '/p' } }, { id: 'ghost', patch: { title: 'x' } }],
      deletes: ['2']
    })
    expect(Object.keys(stored()).sort()).toEqual(['1', '3'])
    expect(stored()['1']).toMatchObject({ title: 'One', updatedAt: 7 })
    expect(h.revalidated.sort()).toEqual(['1', '3'])
    expect(h.forgotten).toEqual(['2'])
    lib.applyWallpaperChanges({})
  })

  it('resets the fps overrides and says how many there were', () => {
    seed(wp('1', { fpsOverride: 30 }), wp('2', { fpsOverride: 60 }), wp('3'))
    expect(lib.resetAllFpsOverrides()).toEqual({ count: 2 })
    expect(stored()['1'].fpsOverride).toBeUndefined()
    expect(lib.resetAllFpsOverrides()).toEqual({ count: 0 })
  })

  it('resets crash marks and keeps the note', () => {
    seed(
      wp('1', { compat: { runtimeCrashes: 2, note: 'keep me' } as never }),
      wp('2', { compat: { freshLaunch: 'crash' } as never }),
      wp('3', { compat: { note: 'only a note' } as never }),
      wp('4')
    )
    expect(lib.resetAllCompat()).toBe(2)
    expect(stored()['1'].compat).toEqual({ note: 'keep me' })
    expect(stored()['2'].compat).toBeUndefined()
    expect(stored()['3'].compat).toEqual({ note: 'only a note' })
    expect(lib.resetAllCompat()).toBe(0)
  })
})

describe('classification helpers', () => {
  it('normalizes types and ratings', () => {
    expect(lib.normalizeType('Video')).toBe('video')
    expect(lib.normalizeType('WEB')).toBe('web')
    expect(lib.normalizeType('Application')).toBe('application')
    expect(lib.normalizeType('weird')).toBe('scene')
    expect(lib.normalizeType(undefined)).toBe('scene')
    expect(lib.normalizeRating('Mature')).toBe('mature')
    expect(lib.normalizeRating('Questionable')).toBe('questionable')
    expect(lib.normalizeRating('Everyone')).toBe('everyone')
    expect(lib.normalizeRating('x')).toBe('uncategorized')
  })

  it('reads the rating from the workshop tags and lets the stricter one win', () => {
    expect(lib.deriveRatingFromTags(['Scene', 'Mature'])).toBe('mature')
    expect(lib.deriveRatingFromTags(['Scene'])).toBeUndefined()
    expect(lib.stricterRating('everyone', 'mature')).toBe('mature')
    expect(lib.stricterRating('mature', 'everyone')).toBe('mature')
    expect(lib.stricterRating('everyone')).toBe('everyone')
  })
})

describe('importing', () => {
  it('has nothing to import for a folder that does not exist', async () => {
    await expect(lib.importWallpaperById('404')).resolves.toBeNull()
  })

  it('builds an entry from project.json and the workshop details', async () => {
    fs.mkdirSync(path.join(h.workshop, '5'))
    h.project = { title: 'Forest', type: 'video', file: 'a.mp4', tags: ['Nature'], contentrating: 'Everyone' }
    h.details.set('5', { tags: ['Scene', 'Mature', '1080p'], timeUpdated: 1234, authorSteamId: '765' })
    const meta = await lib.importWallpaperById('5')
    expect(meta).toMatchObject({ id: '5', title: 'Forest', type: 'video', source: 'workshop', subscribed: true, authorSteamId: '765', contentRating: 'mature' })
    expect(stored()['5']).toBeDefined()
  })

  it('leaves the time of an update out that Steam still holds back', async () => {
    fs.mkdirSync(path.join(h.workshop, '5'))
    h.project = { title: 'Forest', type: 'video', file: 'a.mp4' }
    h.details.set('5', { tags: [], timeUpdated: 1234 })
    expect((await lib.importWallpaperById('5'))?.updatedAt).toBe(1234_000)
    h.details.set('5', { tags: [], timeUpdated: 5678 })
    h.heldBack = true
    expect((await lib.importWallpaperById('5'))?.updatedAt).toBe(1234_000)
  })

  it('makes an incomplete entry while there is no project.json yet', async () => {
    fs.mkdirSync(path.join(h.workshop, '6'))
    h.details.set('6', { tags: ['Video', 'Everyone'] })
    const meta = await lib.importWallpaperById('6')
    expect(meta).toMatchObject({ id: '6', source: 'workshop' })
    expect(meta!.downloading || meta!.downloadFailed).toBeTruthy()
  })

  it('keeps the settings of a wallpaper whose folder is only half there again', async () => {
    fs.mkdirSync(path.join(h.workshop, '7'))
    seed(wp('7', { volumeOverride: 20, engineFlags: { hdr: true } as never, propertyOverrides: { a: '1' }, customPreview: '/t/7.png', lastAppliedAt: 5, appliedCount: 4, verifyProblem: 'missing' as never }))
    const meta = await lib.importWallpaperById('7')
    expect(meta).toMatchObject({ volumeOverride: 20, engineFlags: { hdr: true }, propertyOverrides: { a: '1' }, customPreview: '/t/7.png', lastAppliedAt: 5, appliedCount: 4 })
    expect(meta!.verifyProblem).toBeUndefined()
  })

  it('imports a local wallpaper by its id, and not over an entry from another source', async () => {
    const dir = path.join(h.workshop, 'mine')
    fs.mkdirSync(dir)
    h.project = { title: 'Mine', type: 'scene' }
    h.localId = 'local-1'
    await expect(lib.importLocalWallpaper(dir)).resolves.toMatchObject({ id: 'local-1', source: 'local', subscribed: false })
    seed(wp('local-1', { source: 'workshop' }))
    await expect(lib.importLocalWallpaper(dir)).resolves.toBeNull()
    h.localId = null
    await expect(lib.importLocalWallpaper(dir)).resolves.toBeNull()
  })

  it('gives the editor\'s copy of a Workshop wallpaper its folder name, other copies stay hidden', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'editor-copy-'))
    fs.writeFileSync(path.join(dir, 'project.json'), '{}')
    h.project = { title: 'Mine', type: 'scene' }
    h.localId = '1111948150'
    seed(wp('1111948150', { source: 'workshop' }))
    await expect(lib.importLocalWallpaper(dir)).resolves.toBeNull()
    await expect(lib.importLocalWallpaper(dir, { besideWorkshop: true })).resolves.toMatchObject({ id: path.basename(dir), source: 'local', localPath: dir })
    expect(lib.getWallpaper('1111948150')?.source).toBe('workshop')
  })

  it('keeps what changed while a local wallpaper was imported again', async () => {
    const dir = path.join(h.workshop, 'mine')
    fs.mkdirSync(dir)
    h.project = { title: 'Mine', type: 'scene' }
    h.localId = 'mine'
    seed(wp('mine', { source: 'local', localPath: dir }))
    const importing = lib.importLocalWallpaper(dir)
    lib.updateWallpaper('mine', { volumeOverride: 40 })
    await expect(importing).resolves.toMatchObject({ title: 'Mine', volumeOverride: 40 })
    const again = lib.importLocalWallpaper(dir)
    lib.deleteWallpaper('mine')
    await expect(again).resolves.toBeNull()
    expect(stored()['mine']).toBeUndefined()
  })

  it('takes a wallpaper the watcher took in from the same folder meanwhile, but no other one', async () => {
    const dir = path.join(h.workshop, 'mine')
    fs.mkdirSync(dir)
    h.project = { title: 'Mine', type: 'scene' }
    h.localId = 'mine'
    const meanwhile = async (localPath: string) => {
      seed()
      const importing = lib.importLocalWallpaper(dir)
      await Promise.resolve()
      seed(wp('mine', { source: 'local', localPath, volumeOverride: 40 }))
      return importing
    }
    await expect(meanwhile(dir)).resolves.toMatchObject({ id: 'mine', localPath: dir, volumeOverride: 40 })
    await expect(meanwhile('/elsewhere/mine')).resolves.toBeNull()
  })

  it('does not import a folder without project.json as a local wallpaper', async () => {
    h.localId = 'x'
    h.project = null
    await expect(lib.importLocalWallpaper(h.workshop)).resolves.toBeNull()
  })

  it('keeps the first library that holds an id', async () => {
    const first = fs.mkdtempSync(path.join(os.tmpdir(), 'libA-'))
    const second = fs.mkdtempSync(path.join(os.tmpdir(), 'libB-'))
    const a = path.join(first, 'w')
    const b = path.join(second, 'w')
    fs.mkdirSync(a)
    fs.mkdirSync(b)
    fs.writeFileSync(path.join(a, 'project.json'), '{}')
    h.roots = [first, second]
    h.project = { title: 'W', type: 'scene' }
    h.localId = 'dup'
    seed(wp('dup', { source: 'local', localPath: a }))
    await expect(lib.importLocalWallpaper(b)).resolves.toBeNull()
    seed(wp('dup', { source: 'local', localPath: b }))
    fs.writeFileSync(path.join(b, 'project.json'), '{}')
    await expect(lib.importLocalWallpaper(a)).resolves.toMatchObject({ localPath: a })
  })
})
