import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const data = vi.hoisted(() => ({ folders: [] as unknown[], wallpapers: {} as Record<string, unknown> }))
vi.mock('./library-store', () => ({
  store: {
    get: (k: 'folders' | 'wallpapers') => data[k],
    set: (k: 'folders' | 'wallpapers', v: never) => { data[k] = v }
  }
}))

const f = await import('./library-folders')

beforeEach(() => {
  data.folders = []
  data.wallpapers = {}
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
})

const items = (id: string) => f.getAllFolders().find((x) => x.id === id)!.items

describe('folders', () => {
  it('creates folders and nests only under a known parent', () => {
    const a = f.createFolder('A')
    const b = f.createFolder('B', a.id)
    const c = f.createFolder('C', 'missing')
    expect(b.parentId).toBe(a.id)
    expect(c.parentId).toBeUndefined()
    expect(f.getAllFolders()).toHaveLength(3)
  })

  it('renames a folder', () => {
    const a = f.createFolder('A')
    expect(f.renameFolder(a.id, 'Z')!.title).toBe('Z')
    expect(f.renameFolder('nope', 'x')).toBeNull()
  })

  it('moves the children of a deleted folder up one level', () => {
    const a = f.createFolder('A')
    const b = f.createFolder('B', a.id)
    const c = f.createFolder('C', b.id)
    f.deleteFolder(b.id)
    expect(f.getAllFolders().find((x) => x.id === c.id)!.parentId).toBe(a.id)
    f.deleteFolder(a.id)
    expect(f.getAllFolders().find((x) => x.id === c.id)!.parentId).toBeUndefined()
  })

  it('keeps an item in one folder at a time', () => {
    const a = f.createFolder('A')
    const b = f.createFolder('B')
    f.addItemsToFolder(a.id, ['1', '2'])
    f.addItemsToFolder(b.id, ['2', '3', '3'])
    expect(items(a.id)).toEqual(['1'])
    expect(items(b.id)).toEqual(['2', '3'])
    expect(f.addItemsToFolder('missing', ['1'])).toBeNull()
  })

  it('removes items from a folder', () => {
    const a = f.createFolder('A')
    f.addItemsToFolder(a.id, ['1', '2'])
    f.removeItemsFromFolder(a.id, ['1'])
    expect(items(a.id)).toEqual(['2'])
  })

  it('drops unknown and doubled ids on cleanup', () => {
    const a = f.createFolder('A')
    const b = f.createFolder('B')
    data.wallpapers = { '1': {}, '2': {} }
    const folders = data.folders as { id: string; items: string[] }[]
    folders[0].items = ['1', 'ghost']
    folders[1].items = ['1', '2']
    expect(f.cleanupFolders()).toBe(2)
    expect(items(a.id)).toEqual(['1'])
    expect(items(b.id)).toEqual(['2'])
    expect(f.cleanupFolders()).toBe(0)
  })
})

describe('importWEConfig', () => {
  function configFile(json: unknown): string {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'we-')), 'config.json')
    fs.writeFileSync(file, JSON.stringify(json))
    return file
  }

  const library = (...ids: string[]) => Object.fromEntries(ids.map((id) => [id, { id, source: 'workshop' }]))
  const profile = (...folders: unknown[]) => ({ general: { browser: { folders } } })
  const folder = (title: string, keys: string[], subfolders: unknown[] = []) => ({
    title,
    items: Object.fromEntries(keys.map((k) => [k, true])),
    subfolders
  })
  const tree = () =>
    f.getAllFolders().map((x) => [x.title, x.parentId ? f.getAllFolders().find((p) => p.id === x.parentId)!.title : '', x.items])

  it('files workshop and local wallpapers into folders and subfolders', () => {
    data.wallpapers = {
      '11': { id: '11', source: 'workshop', localPath: '/lib/431960/11' },
      mine: { id: 'mine', source: 'local', localPath: '/lib/local/Rain' }
    }
    const file = configFile({
      u: profile(folder('Nature', ['11', '99'], [folder('Wet', ['D:/SL/steamapps/common/wallpaper_engine/projects/myprojects/Rain/index.html', 'D:/x/y.mp4'])]))
    })
    expect(f.importWEConfig(file)).toEqual({ folders: 2, missingIds: ['99'], unmatched: 1 })
    expect(tree()).toEqual([['Nature', '', ['11']], ['Wet', 'Nature', ['mine']]])
  })

  it('takes the folders of every profile, the fullest one deciding where a wallpaper goes', () => {
    data.wallpapers = library('1', '2', '3', '4', '5', '6', '7')
    const file = configFile({
      small: profile(folder('Cats', ['1', '2']), folder('Dogs', ['3'])),
      big: profile(folder('Best', ['1', '4', '5', '6']), folder('Cats', ['7'])),
      none: { general: { playlists: [{ name: 'Mix', items: [] }] } }
    })
    expect(f.importWEConfig(file).folders).toBe(3)
    expect(tree()).toEqual([['Best', '', ['1', '4', '5', '6']], ['Cats', '', ['7', '2']], ['Dogs', '', ['3']]])
  })

  it('adds to a folder that is already there and leaves wallpapers the user filed', () => {
    data.wallpapers = library('1', '2', '3', '4')
    const cats = f.createFolder('Cats')
    const own = f.createFolder('Own')
    f.addItemsToFolder(cats.id, ['1'])
    f.addItemsToFolder(own.id, ['2'])
    const file = configFile({ u: profile(folder('Cats', ['1', '2', '3']), { items: { '4': true } }) })
    f.importWEConfig(file)
    f.importWEConfig(file)
    expect(tree()).toEqual([['Cats', '', ['1', '3']], ['Own', '', ['2']], ['Untitled', '', ['4']]])
  })

  it('moves wallpapers out of a folder it may replace', () => {
    data.wallpapers = library('1', '2')
    const stand = f.createFolder('Mix')
    f.addItemsToFolder(stand.id, ['1', '2'])
    f.importWEConfig(configFile({ u: profile(folder('Cats', ['1'])) }), new Set([stand.id]))
    expect(tree()).toEqual([['Mix', '', ['2']], ['Cats', '', ['1']]])
  })

  it('reads a config with a byte order mark', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'we-')), 'config.json')
    fs.writeFileSync(file, '\uFEFF' + JSON.stringify({ u: profile(folder('Cats', [])) }))
    expect(f.importWEConfig(file).folders).toBe(1)
  })

  it('handles a file without any profile data', () => {
    expect(f.importWEConfig(configFile([]))).toEqual({ folders: 0, missingIds: [], unmatched: 0 })
  })
})
