import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WallpaperMeta } from '@shared/types'

const h = vi.hoisted(() => ({
  data: { wallpapers: {}, tags: [], folders: [], resolutionsVersion: 0, seen: {}, checkedAt: {} } as Record<string, unknown>,
  workshop: '',
  roots: [] as string[],
  listed: [] as string[],
  states: new Map<string, { downloading: boolean; failed: boolean }>(),
  thumbs: '/tmp',
  steamRunning: false,
  subscribed: [] as string[],
  subscribedFails: false,
  subscribedLater: null as string[] | null,
  subscribedCalls: 0,
  identity: 'wallpaper-engine',
  stuck: new Set<string>(),
  downloaded: [] as string[],
  details: new Map<string, { authorSteamId: string; tags: string[]; timeUpdated?: number }>(),
  whileAskingSteam: null as (() => void) | null,
  backupHolds: true,
  hashed: [] as string[],
  asked: [] as string[],
  revalidated: [] as string[],
  openStore: () => ({
    path: '/tmp/library.json',
    get: (key: string): unknown => h.data[key],
    set: (key: string, value: unknown): void => {
      h.data[key] = value
    }
  })
}))

vi.mock('../utils/safeStore', () => ({ openStore: h.openStore, openCacheStore: h.openStore }))
vi.mock('../utils/paths', () => ({
  getExtraLibraryRoots: () => h.roots,
  getThumbnailsPath: () => h.thumbs,
  isListedLibrary: (dir: string) => h.listed.includes(dir),
  getWorkshopPath: () => h.workshop
}))
vi.mock('../utils/hdr', () => ({ detectFeatures: async () => ({}) }))
vi.mock('./config.service', () => ({ getSteamIdentity: () => h.identity }))
vi.mock('./playlist.service', () => ({ cleanupPlaylists: () => {} }))
vi.mock('./backup.service', () => ({
  hasBackupFiles: () => true,
  backupMatchesSource: async (_source: string, backup: string) => {
    h.hashed.push(backup)
    return h.backupHolds
  }
}))
vi.mock('./workshop.service', () => ({
  getWorkshopDetails: async (ids: string[]) => {
    h.asked.push(...ids)
    h.whileAskingSteam?.()
    return h.details
  },
  getUnavailableWorkshopItems: async () => new Set<string>()
}))
vi.mock('../utils/videoDurationCache', () => ({
  cachedDuration: () => undefined,
  cachedCodec: () => undefined,
  forgetDuration: () => {},
  pruneDurations: () => {},
  revalidateDuration: async (w: { id: string }) => {
    h.revalidated.push(w.id)
    return false
  },
  fillMissingDurations: async () => false
}))
vi.mock('./steam.service', () => ({
  isSteamRunning: () => h.steamRunning,
  getItemDownloadStatus: async (id: bigint) => h.states.get(String(id)) ?? { downloading: false, failed: false },
  getSubscribedItems: async () => {
    if (h.subscribedFails) throw new Error('steam went away')
    h.subscribedCalls++
    return h.subscribedCalls > 1 && h.subscribedLater ? h.subscribedLater : h.subscribed
  },
  isItemStuckNeverDownloaded: async (id: bigint) => h.stuck.has(String(id)),
  downloadItem: async (id: bigint) => {
    h.downloaded.push(String(id))
  }
}))

let tmp = ''

async function boot() {
  vi.resetModules()
  return await import('./library.service')
}

function stored(): Record<string, WallpaperMeta> {
  return h.data.wallpapers as Record<string, WallpaperMeta>
}

function makeItem(root: string, name: string, project: Record<string, unknown> | null = { title: `Item ${name}`, type: 'scene', file: 'scene.json' }): string {
  const dir = path.join(root, name)
  fs.mkdirSync(dir, { recursive: true })
  if (project) {
    fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ preview: 'preview.jpg', ...project }))
    fs.writeFileSync(path.join(dir, 'preview.jpg'), 'x')
  }
  fs.writeFileSync(path.join(dir, 'scene.json'), '{}')
  return dir
}

function entry(id: string, patch: Partial<WallpaperMeta> = {}): WallpaperMeta {
  return {
    id,
    title: `Old ${id}`,
    type: 'scene',
    contentRating: 'everyone',
    localPath: path.join(h.workshop, id),
    createdAt: 1,
    updatedAt: 5000,
    subscribed: true,
    appliedCount: 0,
    source: 'workshop',
    tags: [],
    categories: [],
    fileSize: 10,
    ...patch
  } as WallpaperMeta
}

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 30))
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wem-scan-'))
  h.workshop = path.join(tmp, 'workshop')
  fs.mkdirSync(h.workshop)
  h.data.wallpapers = {}
  h.data.seen = {}
  h.roots = []
  h.listed = []
  h.states = new Map()
  h.thumbs = path.join(tmp, 'thumbs')
  fs.mkdirSync(h.thumbs)
  h.steamRunning = false
  h.subscribed = []
  h.subscribedFails = false
  h.subscribedLater = null
  h.subscribedCalls = 0
  h.identity = 'wallpaper-engine'
  h.stuck = new Set()
  h.downloaded = []
  h.details = new Map()
  h.whileAskingSteam = null
  h.backupHolds = true
  h.hashed = []
  h.asked = []
  h.revalidated = []
})

afterEach(async () => {
  await settle()
  fs.rmSync(tmp, { recursive: true, force: true })
})

describe('scanLibrary workshop folders', () => {
  it('imports folders with a project.json and skips them on the next scan', async () => {
    makeItem(h.workshop, '100', { title: 'Alpha', type: 'Video', contentrating: 'Mature', tags: ['Anime'] })
    makeItem(h.workshop, '200', { title: 'Beta' })
    const { scanLibrary } = await boot()
    expect(await scanLibrary()).toEqual({ imported: 2, skipped: 0, removed: 0 })
    expect(stored()['100']).toMatchObject({
      title: 'Alpha',
      type: 'video',
      contentRating: 'mature',
      tags: ['Anime'],
      source: 'workshop',
      subscribed: true
    })
    expect(stored()['200'].title).toBe('Beta')
    await settle()
    expect(await scanLibrary()).toEqual({ imported: 0, skipped: 2, removed: 0 })
  })

  it('ignores dot folders and plain files', async () => {
    makeItem(h.workshop, '.reverify-5')
    fs.writeFileSync(path.join(h.workshop, 'notes.txt'), 'x')
    const { scanLibrary } = await boot()
    expect(await scanLibrary()).toEqual({ imported: 0, skipped: 0, removed: 0 })
    expect(Object.keys(stored())).toEqual([])
  })

  it('records a folder without project.json as an unfinished download', async () => {
    makeItem(h.workshop, '300', null)
    h.details.set('300', { authorSteamId: 'a1', tags: ['Video', 'Mature', '1920 x 1080'] })
    const { scanLibrary } = await boot()
    expect(await scanLibrary()).toEqual({ imported: 1, skipped: 0, removed: 0 })
    expect(stored()['300']).toMatchObject({ type: 'video', contentRating: 'mature', authorSteamId: 'a1', downloading: true })
  })

  it('updates the flags of a known unfinished item and counts it as skipped', async () => {
    makeItem(h.workshop, '300', null)
    h.data.wallpapers = { '300': entry('300', { downloading: false, type: 'scene', title: 'Kept title' }) }
    h.steamRunning = true
    const { scanLibrary } = await boot()
    expect(await scanLibrary()).toEqual({ imported: 0, skipped: 1, removed: 0 })
    expect(stored()['300']).toMatchObject({ title: 'Kept title', downloading: false, downloadFailed: false })
    h.steamRunning = false
    h.data.wallpapers = { '300': entry('300', { downloading: false, type: 'scene' }) }
    const again = await boot()
    expect(await again.scanLibrary()).toEqual({ imported: 0, skipped: 1, removed: 0 })
    expect(stored()['300'].downloading).toBe(true)
  })

  it('forgets a failed download once the folder is complete, also while Steam is closed', async () => {
    const dir = makeItem(h.workshop, '300')
    h.data.wallpapers = { '300': entry('300', { downloading: false, downloadFailed: true, previewLocal: path.join(dir, 'preview.jpg'), volumeOverride: 30 }) }
    const { scanLibrary } = await boot()
    await scanLibrary()
    expect(stored()['300'].downloadFailed).toBeFalsy()
    expect(stored()['300'].volumeOverride).toBe(30)
  })

  it('drops workshop entries whose folder is gone and not subscribed', async () => {
    makeItem(h.workshop, '402')
    const thumbnail = path.join(h.thumbs, '400-1.png')
    fs.writeFileSync(thumbnail, 'x')
    h.data.wallpapers = { '400': entry('400', { customPreview: thumbnail }), '401': entry('401', { source: 'backup' }) }
    const { scanLibrary } = await boot()
    const result = await scanLibrary()
    expect(result.removed).toBe(1)
    expect(Object.keys(stored()).sort()).toEqual(['401', '402'])
    expect(fs.existsSync(thumbnail)).toBe(false)
  })

  it('keeps everything while the workshop folder is an empty mount point', async () => {
    h.data.wallpapers = { '400': entry('400') }
    const { scanLibrary } = await boot()
    expect((await scanLibrary()).removed).toBe(0)
    expect(stored()['400']).toBeDefined()
  })

  it('leaves an entry to its backup while the drive of that is unplugged', async () => {
    makeItem(h.workshop, '402')
    const backupDir = path.join(tmp, 'usb', '400')
    h.data.wallpapers = { '400': entry('400', { backedUp: true, backupDir, volumeOverride: 30 }) }
    const { scanLibrary } = await boot()
    expect((await scanLibrary()).removed).toBe(0)
    expect(stored()['400']).toMatchObject({ source: 'backup', localPath: backupDir, volumeOverride: 30 })
  })

  it('counts an item behind a link and one with any folder name', async () => {
    const elsewhere = makeItem(path.join(tmp, 'disk'), '403')
    fs.symlinkSync(elsewhere, path.join(h.workshop, '403'))
    makeItem(h.workshop, '404_named')
    makeItem(h.workshop, 'empty', null)
    h.steamRunning = true
    const { scanLibrary } = await boot()
    await scanLibrary()
    expect(Object.keys(stored()).sort()).toEqual(['403', '404_named'])
    expect(h.asked.every((id) => /^\d+$/.test(id))).toBe(true)
  })

  it('reads a project.json with values of another type', async () => {
    makeItem(h.workshop, '405', { title: 2077, tags: 'Anime', contentrating: 3, file: 5 })
    const { scanLibrary } = await boot()
    await scanLibrary()
    expect(stored()['405']).toMatchObject({ title: '2077', tags: ['Anime'], contentRating: 'uncategorized' })
  })

  it('leaves a backup or library copy playable while Steam has no folder for the item', async () => {
    h.steamRunning = true
    h.subscribed = ['406']
    h.states.set('406', { downloading: true, failed: false })
    h.data.wallpapers = { '406': entry('406', { source: 'backup', localPath: backupFolder('406') }) }
    const { scanLibrary } = await boot()
    await scanLibrary()
    expect(stored()['406'].downloading).toBeFalsy()
  })

  it('keeps a backed up wallpaper as its backup when its folder is gone while Steam is closed', async () => {
    const backupDir = backupFolder('400')
    h.data.wallpapers = { '400': entry('400', { backedUp: true, backupDir, volumeOverride: 30 }) }
    const { scanLibrary } = await boot()
    expect((await scanLibrary()).removed).toBe(0)
    expect(stored()['400']).toMatchObject({ source: 'backup', localPath: backupDir, subscribed: false, volumeOverride: 30 })
  })

  it('keeps what changed in the library while the scan was waiting', async () => {
    makeItem(h.workshop, '500')
    makeItem(h.workshop, '501')
    const lib = await boot()
    await lib.scanLibrary()
    h.data.wallpapers = { ...stored(), '502': entry('502') }
    vi.resetModules()
    const again = await import('./library.service')
    h.details.set('500', { authorSteamId: 'a1', tags: ['Mature'], timeUpdated: 9 })
    h.details.set('501', { authorSteamId: 'a1', tags: ['Mature'], timeUpdated: 9 })
    h.whileAskingSteam = () => {
      again.updateWallpaper('500', { volumeOverride: 40, appliedCount: 3 })
      again.deleteWallpaper('501')
      again.upsertWallpaper(entry('503'))
    }
    const result = await again.scanLibrary()
    expect(result.removed).toBe(1)
    expect(Object.keys(stored()).sort()).toEqual(['500', '503'])
    expect(stored()['500']).toMatchObject({ volumeOverride: 40, appliedCount: 3, updatedAt: 9000, contentRating: 'mature' })
  })

  it('leaves a wallpaper alone that was moved to another library meanwhile', async () => {
    const other = path.join(tmp, 'other')
    fs.mkdirSync(other)
    h.roots = [other]
    const dir = makeItem(h.workshop, '504', null)
    h.data.wallpapers = { '504': entry('504', { subscribed: false }) }
    const again = await boot()
    h.whileAskingSteam = () => {
      const moved = makeItem(other, '504')
      fs.rmSync(dir, { recursive: true, force: true })
      again.updateWallpaper('504', { source: 'local', localPath: moved })
    }
    await again.scanLibrary()
    expect(stored()['504']).toMatchObject({ source: 'local', localPath: path.join(other, '504') })
    expect(stored()['504'].downloading).toBeFalsy()
  })

  it('does not bring back an entry without a folder that was deleted meanwhile', async () => {
    makeItem(h.workshop, '505', null)
    h.data.wallpapers = { '505': entry('505', { localPath: undefined }) }
    const again = await boot()
    h.whileAskingSteam = () => { again.deleteWallpaper('505') }
    await again.scanLibrary()
    expect(stored()['505']).toBeUndefined()
  })

  it('keeps everything when the workshop folder is not mounted', async () => {
    h.workshop = path.join(tmp, 'missing')
    h.data.wallpapers = { '400': entry('400') }
    const { scanLibrary } = await boot()
    expect(await scanLibrary()).toEqual({ imported: 0, skipped: 0, removed: 0 })
    expect(Object.keys(stored())).toEqual(['400'])
  })

  it('tracks a subscribed item that has no folder yet and nudges a stuck one', async () => {
    h.steamRunning = true
    h.subscribed = ['500', '501']
    h.stuck = new Set(['501'])
    const { scanLibrary } = await boot()
    expect(await scanLibrary()).toEqual({ imported: 2, skipped: 0, removed: 0 })
    expect(h.downloaded).toEqual(['501'])
    expect(stored()['500']).toMatchObject({ downloading: false, source: 'workshop' })
  })

  it('does not read an empty subscription list as unsubscribed from everything', async () => {
    makeItem(h.workshop, '600')
    h.steamRunning = true
    h.subscribed = []
    h.data.wallpapers = { '600': entry('600', { backedUp: true, backupDir: path.join(tmp, 'backup', '600') }) }
    const { scanLibrary } = await boot()
    await scanLibrary()
    expect(stored()['600']).toMatchObject({ source: 'workshop', subscribed: true })
  })

  it('does not read a list from another Steam identity as the subscriptions', async () => {
    makeItem(h.workshop, '600')
    h.steamRunning = true
    h.identity = 'spacewar'
    h.subscribed = ['1']
    h.data.wallpapers = { '600': entry('600') }
    const { scanLibrary } = await boot()
    await scanLibrary()
    expect(stored()['600'].subscribed).toBe(true)
  })

  it('keeps every folder when the subscription list cannot be read', async () => {
    makeItem(h.workshop, '600')
    h.steamRunning = true
    h.subscribedFails = true
    h.data.wallpapers = { '600': entry('600') }
    const { scanLibrary } = await boot()
    await scanLibrary()
    expect(stored()['600'].source).toBe('workshop')
  })
})

function backupFolder(id: string, title = 'Backed up'): string {
  return makeItem(path.join(tmp, 'backup'), id, { title })
}

describe('scanLibrary unsubscribed items', () => {
  beforeEach(() => {
    h.steamRunning = true
    h.subscribed = ['999']
  })

  it('turns an unsubscribed entry with a backup into a backup entry', async () => {
    const backupDir = backupFolder('700')
    h.data.wallpapers = { '700': entry('700', { backedUp: true, backupDir, downloading: true, downloadFailed: true }) }
    const { scanLibrary } = await boot()
    await scanLibrary()
    expect(stored()['700']).toMatchObject({
      source: 'backup',
      localPath: backupDir,
      subscribed: false,
      downloading: false,
      downloadFailed: false,
      previewLocal: path.join(backupDir, 'preview.jpg')
    })
  })

  it('finds the preview of the backup whatever its case', async () => {
    const backupDir = backupFolder('700')
    fs.renameSync(path.join(backupDir, 'preview.jpg'), path.join(backupDir, 'Preview.JPG'))
    h.data.wallpapers = { '700': entry('700', { backedUp: true, backupDir, previewLocal: '/old/preview.jpg' }) }
    const { scanLibrary } = await boot()
    await scanLibrary()
    expect(stored()['700'].previewLocal).toBe(path.join(backupDir, 'Preview.JPG'))
  })

  it('keeps the old preview when the backup has none', async () => {
    const backupDir = backupFolder('700')
    fs.rmSync(path.join(backupDir, 'preview.jpg'))
    h.data.wallpapers = { '700': entry('700', { backedUp: true, backupDir, previewLocal: '/old/preview.jpg' }) }
    const { scanLibrary } = await boot()
    await scanLibrary()
    expect(stored()['700'].previewLocal).toBe('/old/preview.jpg')
  })

  it('only clears subscribed on an unsubscribed entry without a usable backup', async () => {
    makeItem(h.workshop, '710')
    h.data.wallpapers = { '710': entry('710', { backedUp: true, backupDir: path.join(tmp, 'nowhere') }) }
    const { scanLibrary } = await boot()
    await scanLibrary()
    expect(stored()['710']).toMatchObject({ source: 'workshop', subscribed: false })
  })

  it('removes the folder Steam left behind once the backup is complete', async () => {
    const backupDir = backupFolder('720')
    const dir = makeItem(h.workshop, '720')
    h.data.wallpapers = { '720': entry('720', { backedUp: true, backupDir }) }
    const { scanLibrary } = await boot()
    const result = await scanLibrary()
    expect(fs.existsSync(dir)).toBe(false)
    expect(stored()['720']).toMatchObject({ source: 'backup', localPath: backupDir })
    expect(result).toEqual({ imported: 1, skipped: 0, removed: 0 })
    expect(h.hashed).toEqual([backupDir])
  })

  it('leaves the folder when the backup does not match', async () => {
    const backupDir = backupFolder('720')
    const dir = makeItem(h.workshop, '720')
    h.backupHolds = false
    h.data.wallpapers = { '720': entry('720', { backedUp: true, backupDir }) }
    const { scanLibrary } = await boot()
    await scanLibrary()
    expect(fs.existsSync(dir)).toBe(true)
    expect(stored()['720'].source).toBe('backup')
  })

  it('leaves the folder when Steam lists the item again after the check', async () => {
    const backupDir = backupFolder('720')
    const dir = makeItem(h.workshop, '720')
    h.data.wallpapers = { '720': entry('720', { backedUp: true, backupDir }) }
    const { scanLibrary } = await boot()
    h.subscribedLater = ['999', '720']
    await scanLibrary()
    expect(fs.existsSync(dir)).toBe(true)
  })

  it('never removes a backup that sits in the workshop folder itself', async () => {
    const dir = makeItem(h.workshop, '730')
    h.data.wallpapers = { '730': entry('730', { backedUp: true, backupDir: dir }) }
    const { scanLibrary } = await boot()
    await scanLibrary()
    expect(fs.existsSync(dir)).toBe(true)
    expect(h.hashed).toEqual([])
  })

  it('does not import a leftover folder that belongs to a backup entry', async () => {
    const backupDir = backupFolder('740')
    makeItem(h.workshop, '740')
    h.backupHolds = false
    h.data.wallpapers = { '740': entry('740', { backedUp: true, backupDir }) }
    const { scanLibrary } = await boot()
    await scanLibrary()
    expect(stored()['740'].localPath).toBe(backupDir)
    expect(stored()['740'].title).toBe('Old 740')
  })

  it('does not import a leftover folder without project.json as unfinished', async () => {
    makeItem(h.workshop, '750', null)
    const { scanLibrary } = await boot()
    await scanLibrary()
    expect(stored()['750']).toBeUndefined()
  })
})

function known(id: string, patch: Partial<WallpaperMeta> = {}): WallpaperMeta {
  const dir = makeItem(h.workshop, id)
  return entry(id, { localPath: dir, previewLocal: path.join(dir, 'preview.jpg'), ...patch })
}

describe('scanLibrary known items', () => {
  it('re-reads project.json when the workshop item was updated', async () => {
    h.data.wallpapers = { '800': known('800') }
    fs.writeFileSync(path.join(h.workshop, '800', 'project.json'), JSON.stringify({ title: 'Changed', preview: 'preview.jpg', contentrating: 'Mature' }))
    h.details.set('800', { authorSteamId: 'a2', tags: ['Mature'], timeUpdated: 9 })
    const { scanLibrary } = await boot()
    const result = await scanLibrary()
    expect(result).toEqual({ imported: 0, skipped: 1, removed: 0 })
    expect(stored()['800']).toMatchObject({ title: 'Changed', contentRating: 'mature', updatedAt: 9000, authorSteamId: 'a2' })
    expect(h.revalidated).toEqual(['800'])
  })

  it('patches the time, author, rating and subscription without re-reading', async () => {
    h.steamRunning = true
    h.subscribed = ['810']
    h.data.wallpapers = { '810': known('810', { subscribed: false, contentRating: 'everyone', resolutions: undefined }) }
    h.details.set('810', { authorSteamId: 'a3', tags: ['Questionable', '1920 x 1080'] })
    const { scanLibrary } = await boot()
    await scanLibrary()
    expect(stored()['810']).toMatchObject({
      title: 'Old 810',
      subscribed: true,
      contentRating: 'questionable',
      authorSteamId: 'a3'
    })
    expect(stored()['810'].resolutions).toBeDefined()
    expect(h.revalidated).toEqual([])
  })

  it('never lowers a rating from live tags', async () => {
    h.data.wallpapers = { '820': known('820', { contentRating: 'mature' }) }
    h.details.set('820', { authorSteamId: 'a4', tags: ['Everyone'] })
    const { scanLibrary } = await boot()
    await scanLibrary()
    expect(stored()['820'].contentRating).toBe('mature')
  })

  it('keeps the rating Steam led to when it rebuilds without Steam', async () => {
    h.data.wallpapers = { '821': known('821', { contentRating: 'mature', fileSize: undefined }) }
    const { scanLibrary } = await boot()
    await scanLibrary()
    expect(stored()['821'].contentRating).toBe('mature')
  })

  it('takes an update in once Steam has downloaded it', async () => {
    h.steamRunning = true
    h.subscribed = ['822']
    h.data.wallpapers = { '822': known('822') }
    h.details.set('822', { authorSteamId: 'a', tags: [], timeUpdated: 9 })
    h.states.set('822', { downloading: false, failed: true })
    const { scanLibrary } = await boot()
    await scanLibrary()
    expect(stored()['822'].updatedAt).toBe(5000)
    h.states.clear()
    await scanLibrary()
    expect(stored()['822']).toMatchObject({ updatedAt: 9000, title: 'Item 822' })
  })

  it('imports an item without a preview once and finds one in another case', async () => {
    makeItem(h.workshop, '823', { title: 'None', preview: 'gone.jpg' })
    makeItem(h.workshop, '824', { title: 'Cased', preview: 'Preview.JPG' })
    const { scanLibrary } = await boot()
    expect((await scanLibrary()).imported).toBe(2)
    expect(stored()['824'].previewLocal).toBe(path.join(h.workshop, '824', 'preview.jpg'))
    await settle()
    expect(await scanLibrary()).toEqual({ imported: 0, skipped: 2, removed: 0 })
  })

  it('rebuilds an entry whose preview or size is missing', async () => {
    h.data.wallpapers = { '830': known('830', { fileSize: undefined, title: 'Stale' }) }
    const { scanLibrary } = await boot()
    expect(await scanLibrary()).toEqual({ imported: 1, skipped: 0, removed: 0 })
    expect(stored()['830'].title).toBe('Item 830')
    expect(h.revalidated).toEqual(['830'])
  })

  it('marks leftover entries as unsubscribed', async () => {
    h.steamRunning = true
    h.subscribed = ['999']
    makeItem(h.workshop, '840')
    h.data.wallpapers = { '840': entry('840') }
    const { scanLibrary } = await boot()
    await scanLibrary()
    expect(stored()['840'].subscribed).toBe(false)
  })
})

describe('scanLibrary extra libraries', () => {
  let lib = ''

  beforeEach(() => {
    lib = path.join(tmp, 'lib')
    fs.mkdirSync(lib)
    h.roots = [lib]
  })

  it('imports local wallpapers and skips them once known', async () => {
    makeItem(lib, '900', { title: 'Local one' })
    makeItem(lib, 'handmade', { title: 'Named' })
    const { scanLibrary } = await boot()
    expect(await scanLibrary()).toEqual({ imported: 2, skipped: 0, removed: 0 })
    expect(stored()['900']).toMatchObject({ source: 'local', subscribed: false, title: 'Local one' })
    expect(stored()['handmade'].source).toBe('local')
    await settle()
    expect(await scanLibrary()).toEqual({ imported: 0, skipped: 2, removed: 0 })
  })

  it('keeps the id of a local wallpaper after publishing wrote a workshopid into its project.json', async () => {
    const dir = makeItem(lib, 'handmade', { title: 'Mine' })
    const { scanLibrary, importLocalWallpaper } = await boot()
    await scanLibrary()
    stored()['handmade'] = { ...stored()['handmade'], appliedCount: 4 }
    fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ title: 'Mine', type: 'scene', file: 'scene.json', preview: 'preview.jpg', workshopid: '3300112233' }))
    await settle()
    expect(await scanLibrary()).toEqual({ imported: 0, skipped: 1, removed: 0 })
    expect(Object.keys(stored())).toEqual(['handmade'])
    expect(stored()['handmade'].appliedCount).toBe(4)
    const imported = await importLocalWallpaper(dir)
    expect(imported?.id).toBe('handmade')
    expect(Object.keys(stored())).toEqual(['handmade'])
  })

  it('still lets the Workshop copy of a published local wallpaper take its id', async () => {
    const dir = makeItem(lib, 'handmade', { title: 'Mine' })
    const { scanLibrary } = await boot()
    await scanLibrary()
    fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ title: 'Mine', type: 'scene', file: 'scene.json', preview: 'preview.jpg', workshopid: '3300112233' }))
    makeItem(h.workshop, '3300112233', { title: 'From Steam' })
    await settle()
    await scanLibrary()
    expect(stored()['3300112233']).toMatchObject({ source: 'workshop', title: 'From Steam' })
  })

  it('keeps the editor copy of a Workshop wallpaper under its folder name through a scan', async () => {
    makeItem(h.workshop, '3300112244', { title: 'From Steam' })
    const dir = makeItem(lib, 'My edit', { title: 'Mine' })
    fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ title: 'Mine', type: 'scene', file: 'scene.json', preview: 'preview.jpg', workshopid: '3300112244' }))
    const { scanLibrary, importLocalWallpaper } = await boot()
    await scanLibrary()
    expect(stored()['My edit']).toBeUndefined()
    expect((await importLocalWallpaper(dir, { besideWorkshop: true }))?.id).toBe('My edit')
    await settle()
    await scanLibrary()
    expect(stored()['My edit']).toMatchObject({ source: 'local', localPath: dir })
    expect(stored()['3300112244']).toMatchObject({ source: 'workshop', title: 'From Steam' })
  })

  it('leaves ids the workshop folder already has alone', async () => {
    makeItem(lib, '910')
    makeItem(h.workshop, '910', { title: 'From Steam' })
    const { scanLibrary } = await boot()
    await scanLibrary()
    expect(stored()['910']).toMatchObject({ source: 'workshop', title: 'From Steam' })
  })

  it('keeps entries of an empty mount point, of a damaged project.json and of a library that is the backup folder too', async () => {
    h.data.wallpapers = { '920': entry('920', { source: 'local', localPath: path.join(lib, '920') }) }
    const { scanLibrary } = await boot()
    expect((await scanLibrary()).removed).toBe(0)
    makeItem(lib, '920')
    fs.writeFileSync(path.join(lib, '920', 'project.json'), '{"title": ')
    expect((await scanLibrary()).removed).toBe(0)
    h.roots = []
    h.listed = [lib]
    expect((await scanLibrary()).removed).toBe(0)
    expect(stored()['920']).toBeDefined()
  })

  it('removes a local entry whose folder vanished from a mounted root', async () => {
    fs.mkdirSync(path.join(lib, 'other'))
    h.data.wallpapers = { '920': entry('920', { source: 'local', localPath: path.join(lib, '920') }) }
    const { scanLibrary } = await boot()
    expect(await scanLibrary()).toEqual({ imported: 0, skipped: 0, removed: 1 })
    expect(stored()['920']).toBeUndefined()
  })

  it('keeps a local entry whose root is not mounted', async () => {
    const gone = path.join(tmp, 'unplugged')
    h.roots = [gone]
    h.data.wallpapers = { '920': entry('920', { source: 'local', localPath: path.join(gone, '920') }) }
    const { scanLibrary } = await boot()
    expect(await scanLibrary()).toEqual({ imported: 0, skipped: 0, removed: 0 })
    expect(stored()['920']).toBeDefined()
  })

  it('drops a local entry once the root is no longer configured', async () => {
    h.roots = []
    h.data.wallpapers = { '920': entry('920', { source: 'local', localPath: path.join(lib, '920') }) }
    const { scanLibrary } = await boot()
    expect((await scanLibrary()).removed).toBe(1)
  })

  it('asks Steam about numeric local ids only', async () => {
    makeItem(lib, '930')
    makeItem(lib, 'plain')
    h.details.set('930', { authorSteamId: 'a5', tags: [] })
    const { scanLibrary } = await boot()
    await scanLibrary()
    expect(stored()['930'].authorSteamId).toBe('a5')
    expect(stored()['plain'].authorSteamId).toBeUndefined()
  })
})
