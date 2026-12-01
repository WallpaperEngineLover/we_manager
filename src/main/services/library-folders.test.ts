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

  it('imports folders and playlists of the richest profile', () => {
    const file = configFile({
      '~': { general: { browser: { folders: [{ title: 'Cats', items: { '11': {}, 'x': {} } }] }, playlists: [
        { name: 'Mix', items: ['C:/steamapps/workshop/content/431960/22/scene.pkg', 'junk'] },
        { name: 'Empty', items: [] }
      ] } },
      other: { general: {} }
    })
    expect(f.importWEConfig(file)).toEqual({ folders: 1, playlists: 2 })
    const all = f.getAllFolders()
    expect(all.map((x) => x.title)).toEqual(['Cats', 'Mix'])
    expect(all[0].items).toEqual(['11'])
    expect(all[1].items).toEqual(['22'])
  })

  it('skips titles that already exist and names the unnamed', () => {
    f.createFolder('Cats')
    const file = configFile({ p: { general: { browser: { folders: [{ title: 'Cats', items: {} }, { items: { '1': 1 } }] }, playlists: [] } } })
    f.importWEConfig(file)
    expect(f.getAllFolders().map((x) => x.title)).toEqual(['Cats', 'Untitled'])
  })

  it('handles a file without any profile data', () => {
    expect(f.importWEConfig(configFile([]))).toEqual({ folders: 0, playlists: 0 })
  })
})
