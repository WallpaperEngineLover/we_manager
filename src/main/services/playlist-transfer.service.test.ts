import { DEFAULT_PLAYLIST_SETTINGS } from '@shared/playlistFile'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WallpaperMeta } from '@shared/types'

const env = vi.hoisted(() => ({
  workshop: '',
  wallpapers: {} as Record<string, unknown>,
  folders: [] as { id: string; title: string; items: string[] }[],
  stores: new Map<string, Record<string, unknown>>(),
  scan: vi.fn<() => Promise<void>>(),
  saveConfig: vi.fn<(file: string) => string>(),
  appRules: vi.fn<(file: string, ids: Map<string, string>, only?: string) => number>(),
  importFolders: vi.fn<(file: string, replaceable: Set<string>) => { folders: number; missingIds: string[]; unmatched: number }>()
}))

vi.mock('../utils/safeStore', () => ({
  openStore: (o: { name: string; defaults: Record<string, unknown> }) => {
    const data = structuredClone(o.defaults)
    env.stores.set(o.name, data)
    return { get: (k: string) => data[k], set: (k: string, v: unknown) => { data[k] = v } }
  }
}))
vi.mock('./library.service', () => ({
  getAllWallpapers: () => Object.values(env.wallpapers),
  getWallpaper: (id: string) => env.wallpapers[id] ?? null,
  scanLibrary: env.scan,
  getAllFolders: () => env.folders,
  importWEConfig: env.importFolders,
  deleteFolders: (ids: string[]) => { env.folders = env.folders.filter((f) => !ids.includes(f.id)) }
}))
vi.mock('./steam.service', () => ({ getFavoriteItemIds: () => [] }))
vi.mock('./playlist-store', () => ({ store: { get: () => ({}), set: () => undefined } }))
vi.mock('../utils/paths', () => ({ getWorkshopPath: () => env.workshop }))
vi.mock('../i18n', () => ({ t: (key: string) => key }))

vi.mock('./lwe-binary', () => ({ findWeAssetsDir: () => undefined }))
vi.mock('./config.service', () => ({ importWEConfigFile: env.saveConfig }))
vi.mock('./app-rules.service', () => ({ importWEAppRules: env.appRules }))

const transfer = await import('./playlist-transfer.service')
const playlists = await import('./playlist.service')

let root: string
const file = (name: string) => path.join(root, name)
const write = (name: string, value: unknown) => {
  fs.writeFileSync(file(name), typeof value === 'string' ? value : JSON.stringify(value))
  return file(name)
}
const read = (name: string) => JSON.parse(fs.readFileSync(file(name), 'utf8'))

function addWallpaper(id: string, folder: string, main: string, extra: Partial<WallpaperMeta> = {}) {
  fs.mkdirSync(folder, { recursive: true })
  fs.writeFileSync(path.join(folder, main), '')
  env.wallpapers[id] = { id, title: `T${id}`, source: 'workshop', localPath: folder, file: main, createdAt: 0, ...extra }
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'wem-transfer-'))
  env.workshop = path.join(root, 'steamapps/workshop/content/431960')
  env.wallpapers = {}
  for (const p of playlists.getAllPlaylists().slice()) playlists.deletePlaylist(p.id)
  addWallpaper('111', path.join(env.workshop, '111'), 'scene.json')
  fs.writeFileSync(path.join(env.workshop, '111', 'scene.pkg'), '')
  addWallpaper('222', path.join(env.workshop, '222'), 'clip.mp4')
  addWallpaper('mine', path.join(root, 'extra/mine'), 'index.html', { source: 'local' })
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
})

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true })
})

describe('import', () => {
  it('imports a Wallpaper Engine config and says what was left out', () => {
    const ws = 'C:\\Steam\\steamapps\\workshop\\content\\431960'
    const source = write('config.json', {
      '?installdirectory': 'C:/Steam/steamapps/common/wallpaper_engine',
      u: {
        general: {
          playlists: [
            {
              name: 'A',
              items: [`${ws}\\111\\scene.pkg`, 'D:/steamapps/workshop/content/431960/999/a.mp4', 'C:/Steam/steamapps/common/wallpaper_engine/projects/myprojects/mine/index.html', 'C:/x/unknown/a.mp4', `${ws}\\111\\scene.pkg`],
              settings: { mode: 'never' }
            },
            { name: 'Gone', items: ['D:/steamapps/workshop/content/431960/999/a.mp4'] }
          ]
        }
      }
    })
    const result = transfer.importPlaylistFile(source)
    expect(result).toMatchObject({ kind: 'wallpaper-engine', skipped: 1, missingIds: ['999'], unmatched: 1, neverTitles: ['A'] })
    expect(result.imported).toMatchObject([{ title: 'A', count: 2 }])
    expect(playlists.getAllPlaylists()[0].items).toEqual([{ wallpaperId: '111' }, { wallpaperId: 'mine' }])
  })

  it('names a day and night playlist that has one wallpaper in both lists', () => {
    const day = '/s/431960/111/scene.pkg'
    const night = (wallpaper: string) => ({ file: wallpaper, tag: 'night' })
    const settings = { mode: 'daynight', sunrise: 360, sunset: 1200 }
    const source = write('config.json', {
      u: {
        general: {
          playlists: [
            { name: 'Both', items: [day, night(day), night('/s/431960/222/clip.mp4')], settings },
            { name: 'Loop', items: [day, day, night('/s/431960/222/clip.mp4')], settings }
          ]
        }
      }
    })
    expect(transfer.importPlaylistFile(source).repeatTitles).toEqual(['Both'])
  })

  it('names the schedules that lose a repeated entry', () => {
    const items = ['/s/431960/111/scene.pkg', '/s/431960/222/clip.mp4', '/s/431960/111/scene.pkg']
    const source = write('config.json', {
      u: { general: { playlists: [{ name: 'Day', items, settings: { mode: 'daytime' } }, { name: 'Loop', items, settings: { mode: 'timer' } }] } }
    })
    expect(transfer.importPlaylistFile(source).repeatTitles).toEqual(['Day'])
  })

  it('never replaces a playlist of the same name', () => {
    const original = playlists.createPlaylist('Mix')
    playlists.addItemsToPlaylist(original.id, ['222'])
    const source = write('mix.json', { type: 'we-manager-playlists', version: 1, playlists: [{ title: 'Mix', items: [{ wallpaperId: '111', volume: 5 }] }] })
    transfer.importPlaylistFile(source)
    transfer.importPlaylistFile(source)
    expect(playlists.getAllPlaylists().map((p) => p.title)).toEqual(['Mix', 'Mix (2)', 'Mix (3)'])
    expect(playlists.getPlaylist(original.id)!.items).toEqual([{ wallpaperId: '222' }])
    expect(playlists.getAllPlaylists()[1].items).toEqual([{ wallpaperId: '111', volume: 5 }])
  })

  it('explains a file it cannot read', () => {
    expect(() => transfer.importPlaylistFile(write('a.json', 'not json'))).toThrow('playlist.errNotPlaylistFile')
    expect(() => transfer.importPlaylistFile(write('b.json', { type: 'we-manager-playlists', version: 9 }))).toThrow('playlist.errNewer')
  })
})

describe('config import', () => {
  const config = (settings: Record<string, unknown> = {}) =>
    write('config.json', {
      u: { general: { playlists: [{ name: 'A', items: ['/s/431960/111/scene.pkg', '/s/431960/999/a.mp4'], settings }] } }
    })

  const whole = (source: string) => {
    env.saveConfig.mockReset().mockImplementation((file) => file)
    env.importFolders.mockReset().mockReturnValue({ folders: 0, missingIds: [], unmatched: 0 })
    env.appRules.mockReset().mockReturnValue(2)
    return transfer.importWeConfig(source)
  }

  it('scans before it adds anything, a library may be empty or hold only what a download added', async () => {
    const scanned = env.wallpapers
    env.wallpapers = { '111': scanned['111'] }
    env.scan.mockReset().mockImplementation(async () => {
      expect(env.importFolders).not.toHaveBeenCalled()
      env.wallpapers = scanned
    })
    const source = config()
    await expect(whole(source)).resolves.toMatchObject({ playlists: 1, appRules: 2, configPath: source, report: { missingIds: ['999'] } })
    expect(env.scan).toHaveBeenCalledTimes(1)
    expect(env.appRules).toHaveBeenCalledWith(source, new Map([['A', playlists.getAllPlaylists()[0].id]]))
  })

  it('moves nothing out of a folder, that is left to restoring', async () => {
    env.scan.mockReset().mockResolvedValue(undefined)
    const source = config()
    await whole(source)
    expect(env.importFolders).toHaveBeenCalledWith(source, undefined)
  })

  it('runs one import after the other', async () => {
    const waiting: (() => void)[] = []
    env.scan.mockReset().mockImplementation(() => new Promise<void>((resolve) => { waiting.push(resolve) }))
    const source = config()
    const first = whole(source)
    const second = transfer.importWeConfig(source)
    await vi.waitFor(() => { expect(waiting).toHaveLength(1) })
    waiting[0]()
    await first
    await vi.waitFor(() => { expect(waiting).toHaveLength(2) })
    waiting[1]()
    await expect(second).resolves.toMatchObject({ playlists: 0, report: { already: 1 } })
  })

  it('goes on when the scan fails', async () => {
    env.wallpapers = {}
    env.scan.mockReset().mockRejectedValue(new Error('no workshop folder'))
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await expect(whole(config())).resolves.toMatchObject({ playlists: 0, report: { skipped: 1 } })
  })

  it('does not save another json, our own playlist file included', async () => {
    const source = write('mine.json', { type: 'we-manager-playlists', version: 1, playlists: [] })
    await expect(whole(source)).rejects.toThrow('playlist.errNotWeSource')
    expect(env.saveConfig).not.toHaveBeenCalled()
  })

  it('leaves out what it imported before, but not a playlist that changed', () => {
    transfer.importConfigPlaylists(config())
    expect(transfer.importConfigPlaylists(config()).report).toMatchObject({ imported: [], already: 1 })
    expect(transfer.importConfigPlaylists(config({ delay: 5 })).report.imported).toMatchObject([{ title: 'A (2)' }])
    expect(transfer.importConfigPlaylists(config({ delay: 5 })).report).toMatchObject({ imported: [], already: 1 })
    playlists.addItemsToPlaylist(playlists.getAllPlaylists()[0].id, ['222'])
    expect(transfer.importConfigPlaylists(config()).report.imported).toMatchObject([{ title: 'A (3)' }])
  })

  it('knows a day and night playlist it already imported', () => {
    const settings = { mode: 'daynight', sunrise: 360, sunset: 1200 }
    expect(transfer.importConfigPlaylists(config(settings)).report.imported).toHaveLength(1)
    expect(transfer.importConfigPlaylists(config(settings)).report).toMatchObject({ imported: [], already: 1 })
    expect(transfer.importConfigPlaylists(config({ ...settings, sunset: 1260 })).report.imported).toHaveLength(1)
  })

  it('tells which playlist now stands for each name of the config', () => {
    const own = playlists.createPlaylist('A')
    const first = transfer.importConfigPlaylists(config())
    const id = first.report.imported[0].id
    expect(id).not.toBe(own.id)
    expect(first.idsByName.get('A')).toBe(id)
    expect(transfer.importConfigPlaylists(config()).idsByName.get('A')).toBe(id)
  })

  it('names a playlist that has none in the user\'s language', () => {
    const source = write('config.json', { u: { general: { playlists: [{ items: ['/s/431960/111/scene.pkg'] }] } } })
    expect(transfer.importConfigPlaylists(source).report.imported).toMatchObject([{ title: 'playlist.unnamed' }])
  })

  it('takes any other json as empty', () => {
    expect(transfer.importConfigPlaylists(write('x.json', [])).report).toMatchObject({ imported: [], skipped: 0 })
  })
})

describe('playlists an older version saved as folders', () => {
  const saved = () =>
    write('we-config.json', {
      u: {
        general: {
          browser: { folders: [{ title: 'Cats', items: {} }] },
          playlists: [
            { name: 'Mix', items: ['/s/431960/111/scene.pkg', '/s/431960/222/clip.mp4'], settings: { delay: 5, order: 'random' } },
            { name: 'Cats', items: ['/s/431960/111/scene.pkg'] }
          ]
        }
      },
      v: { general: { playlists: [{ name: 'Mix', items: ['/s/431960/111/scene.pkg', '/s/431960/222/clip.mp4', '/s/431960/555/a.mp4'] }] } }
    })

  beforeEach(() => {
    env.folders = [
      { id: 'a', title: 'Mix', items: ['111'] },
      { id: 'b', title: 'Cats', items: [] },
      { id: 'c', title: 'Own', items: ['111'] }
    ]
    delete env.stores.get('playlist-folders')!.standIns
  })

  const remembered = () => {
    const config = saved()
    transfer.rememberPlaylistFolders(config)
    return config
  }

  it('finds them, but not the folders Wallpaper Engine or the user made', () => {
    const config = remembered()
    expect(transfer.findFolderPlaylists(config)).toEqual([{ folderId: 'a', title: 'Mix', count: 2, exists: false }])
    expect(transfer.findFolderPlaylists(file('missing.json'))).toEqual([])
    env.folders[0].items.push('999')
    expect(transfer.findFolderPlaylists(config)).toEqual([])
  })

  it('never takes a folder made after the first start for one', () => {
    env.folders = []
    transfer.rememberPlaylistFolders(file('missing.json'))
    env.folders = [{ id: 'new', title: 'Mix', items: [] }]
    transfer.rememberPlaylistFolders(saved())
    expect(transfer.findFolderPlaylists(saved())).toEqual([])
  })

  it('finds the folder of a playlist with an empty name', () => {
    const config = write('we-config.json', { u: { general: { playlists: [{ name: '', items: ['/s/431960/111/scene.pkg'] }] } } })
    env.folders = [{ id: 'e', title: '', items: ['111'] }]
    transfer.rememberPlaylistFolders(config)
    expect(transfer.findFolderPlaylists(config)).toMatchObject([{ folderId: 'e' }])
  })

  it('calls a playlist there only when the import would leave it out', () => {
    const config = remembered()
    playlists.addPlaylist('Mix', DEFAULT_PLAYLIST_SETTINGS, [{ wallpaperId: '111' }, { wallpaperId: '222' }])
    expect(transfer.findFolderPlaylists(config)).toMatchObject([{ exists: false }])
  })

  it('does not stop the start when the saved config cannot be read', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect(() => transfer.rememberPlaylistFolders(root)).not.toThrow()
    expect(env.stores.get('playlist-folders')!.standIns).toBeUndefined()
  })

  it('keeps the folders when the import fails', () => {
    const config = remembered()
    env.importFolders.mockReset().mockImplementation(() => { throw new Error('disk full') })
    expect(() => transfer.restoreFolderPlaylists(config, true)).toThrow('disk full')
    expect(env.folders.map((f) => f.id)).toEqual(['a', 'b', 'c'])
  })

  it('imports every playlist whole, with its settings, and removes the folder if asked', () => {
    env.importFolders.mockReset().mockReturnValue({ folders: 1, missingIds: ['777', '555'], unmatched: 2 })
    const config = remembered()
    const kept = transfer.restoreFolderPlaylists(config, false)
    expect(kept).toMatchObject({ removed: 0, report: { imported: [{ title: 'Mix' }, { title: 'Cats' }, { title: 'Mix (2)' }] } })
    expect(kept.report).toMatchObject({ missingIds: ['555', '777'], unmatched: 2 })
    expect(env.importFolders).toHaveBeenLastCalledWith(config, new Set(['a']))
    expect(playlists.getAllPlaylists()[0]).toMatchObject({
      items: [{ wallpaperId: '111' }, { wallpaperId: '222' }],
      settings: { randomize: true, defaultDurationSec: 300 }
    })
    expect(transfer.findFolderPlaylists(config)).toMatchObject([{ exists: true }])
    expect(env.appRules).toHaveBeenLastCalledWith(config, expect.any(Map), 'playlist')
    expect(transfer.restoreFolderPlaylists(config, true)).toMatchObject({ removed: 1, report: { imported: [], already: 3 } })
    expect(env.importFolders).toHaveBeenLastCalledWith(config, new Set(['a']))
    expect(env.folders.map((f) => f.id)).toEqual(['b', 'c'])
    expect(env.stores.get('playlist-folders')!.standIns).toEqual([])
  })
})

describe('matching by folder name', () => {
  it('finds a wallpaper whose main file is in a subfolder', () => {
    addWallpaper('deep', path.join(root, 'extra/deep'), 'project.json', { source: 'local' })
    const source = write('config.json', {
      u: { general: { playlists: [
        { name: 'A', items: [`Z:${path.join(root, 'extra/deep/web/index.html')}`] },
        { name: 'B', items: ['D:/SL/steamapps/common/wallpaper_engine/projects/myprojects/mine/web/index.html'] }
      ] } }
    })
    expect(transfer.importPlaylistFile(source).imported).toMatchObject([{ title: 'A', count: 1 }, { title: 'B', count: 1 }])
  })

  it('is only used for files from Wallpaper Engine\'s own projects folder', () => {
    const source = write('config.json', {
      u: { general: { playlists: [{ name: 'A', items: ['D:/videos/mine/intro.mp4', 'D:/SL/steamapps/common/wallpaper_engine/projects/myprojects/mine/index.html'] }] } }
    })
    expect(transfer.importPlaylistFile(source)).toMatchObject({ imported: [{ count: 1 }], unmatched: 1 })
  })
})

describe('export', () => {
  function sample() {
    const p = playlists.createPlaylist('Mix')
    playlists.addItemsToPlaylist(p.id, ['222', '111', 'mine', 'ghost'])
    return p.id
  }

  it('writes its own file, which imports as an equal copy', async () => {
    const id = sample()
    playlists.updatePlaylistItem(id, '111', { volume: 7, durationSec: 30 })
    expect(await transfer.exportPlaylist(id, 'we-manager', file('out.json'))).toMatchObject({ format: 'we-manager', leftOut: 0 })
    expect(read('out.json').playlists[0].items[1]).toEqual({ wallpaperId: '111', volume: 7, durationSec: 30, title: 'T111' })
    const result = transfer.importPlaylistFile(file('out.json'))
    expect(result.imported).toMatchObject([{ title: 'Mix (2)', count: 3 }])
    expect(result.missingIds).toEqual([])
    expect(result.unmatched).toBe(1)
  })

  it('adds to a Wallpaper Engine config, spelled its way, and keeps the old file', async () => {
    const config = {
      '?installdirectory': 'S:/steamapps/common/wallpaper_engine',
      u: { general: { browser: { folders: [1] }, playlists: [{ name: 'Mix', items: [] }] } }
    }
    write('config.json', config)
    const result = await transfer.exportPlaylist(sample(), 'wallpaper-engine', file('config.json'))
    expect(result).toMatchObject({ title: 'Mix (2)', leftOut: 1 })
    expect(JSON.parse(fs.readFileSync(result.backup!, 'utf8'))).toEqual(config)
    const general = read('config.json').u.general
    expect(general.browser).toEqual({ folders: [1] })
    expect(general.playlists[0]).toEqual({ name: 'Mix', items: [] })
    expect(general.playlists[1].items).toEqual([
      'S:/steamapps/workshop/content/431960/222/clip.mp4',
      'S:/steamapps/workshop/content/431960/111/scene.pkg',
      `Z:${root}/extra/mine/index.html`
    ])
  })

  it('keeps the title order of both lists of a day and night playlist', async () => {
    const dayNight = { source: 'times' as const, sunrise: 360, sunset: 1200 }
    const settings = { ...DEFAULT_PLAYLIST_SETTINGS, sortBy: 'title' as const, dayNight }
    const { id } = playlists.addPlaylist('Both', settings, [{ wallpaperId: 'mine', night: true }, { wallpaperId: '222' }, { wallpaperId: '111' }])
    await transfer.exportPlaylist(id, 'wallpaper-engine', file('both.json'))
    const items: (string | { file: string; tag: string })[] = read('both.json')['~'].general.playlists[0].items
    expect(items.map((item) => (typeof item === 'string' ? path.basename(item) : `${path.basename(item.file)} ${item.tag}`))).toEqual([
      'scene.pkg', 'clip.mp4', 'index.html night'
    ])
  })

  it('writes a new Wallpaper Engine file that imports again', async () => {
    const result = await transfer.exportPlaylist(sample(), 'wallpaper-engine', file('new.json'))
    expect(result.backup).toBeUndefined()
    expect(transfer.importPlaylistFile(file('new.json')).imported).toMatchObject([{ count: 3 }])
  })

  it('does not overwrite the wrong kind of file', async () => {
    const id = sample()
    write('other.json', { something: 1 })
    write('config.json', { u: { general: { playlists: [] } } })
    await expect(transfer.exportPlaylist(id, 'wallpaper-engine', file('other.json'))).rejects.toThrow('playlist.errNotWeConfig')
    await expect(transfer.exportPlaylist(id, 'we-manager', file('config.json'))).rejects.toThrow('playlist.errIsWeConfig')
    expect(read('other.json')).toEqual({ something: 1 })
    expect(read('config.json')).toEqual({ u: { general: { playlists: [] } } })
  })

  it('leaves out a wallpaper whose files are not there', async () => {
    fs.rmSync(path.join(env.workshop, '222'), { recursive: true })
    const result = await transfer.exportPlaylist(sample(), 'wallpaper-engine', file('new.json'))
    expect(result.leftOut).toBe(2)
    expect(read('new.json')['~'].general.playlists[0].items).toHaveLength(2)
  })

  it('refuses a playlist with nothing Wallpaper Engine could open', async () => {
    const p = playlists.createPlaylist('Empty')
    await expect(transfer.exportPlaylist(p.id, 'wallpaper-engine', file('e.json'))).rejects.toThrow('playlist.errNothingToExport')
    expect(fs.existsSync(file('e.json'))).toBe(false)
    await expect(transfer.exportPlaylist('nope', 'we-manager', file('e.json'))).rejects.toThrow('nope')
  })
})
