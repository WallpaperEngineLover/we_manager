import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { findLocalWallpapers, localIdsByPath, localWallpaperId } from './localLibrary'
import { readProjectJson, readProjectJsonSync } from './projectJson'

let tmp = ''

function wallpaper(dir: string, project: unknown = {}): string {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify(project))
  return dir
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wem-local-'))
})

afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }) })

describe('localWallpaperId', () => {
  it('keeps a workshop folder name', async () => {
    expect(await localWallpaperId(wallpaper(path.join(tmp, '123'), { workshopid: '999' }))).toBe('123')
  })

  it('takes the workshop id from project.json for a renamed folder', async () => {
    expect(await localWallpaperId(wallpaper(path.join(tmp, 'renamed'), { workshopid: 456 }))).toBe('456')
  })

  it('falls back to the folder name', async () => {
    expect(await localWallpaperId(wallpaper(path.join(tmp, 'mine'), { workshopid: 'abc' }))).toBe('mine')
    expect(await localWallpaperId(wallpaper(path.join(tmp, 'nulljson'), null))).toBe('nulljson')
  })

  it('reads a project.json with a byte order mark and trailing commas, not a half written one', async () => {
    const dir = wallpaper(path.join(tmp, 'edited'))
    fs.writeFileSync(path.join(dir, 'project.json'), '\uFEFF{"workshopid": "789", "tags": ["Nature",],}')
    expect(await localWallpaperId(dir)).toBe('789')
    expect(await readProjectJson(dir)).toEqual({ workshopid: '789', tags: ['Nature'] })
    expect(readProjectJsonSync(dir)).toEqual({ workshopid: '789', tags: ['Nature'] })
    fs.writeFileSync(path.join(dir, 'project.json'), '{"workshopid": "789",')
    expect(await localWallpaperId(dir)).toBeNull()
  })

  it('is null without a project.json', async () => {
    fs.mkdirSync(path.join(tmp, 'empty'))
    expect(await localWallpaperId(path.join(tmp, 'empty'))).toBeNull()
  })
})

describe('findLocalWallpapers', () => {
  it('lists wallpapers of every root, first root wins, missing roots are not mounted', async () => {
    const a = path.join(tmp, 'a')
    const b = path.join(tmp, 'b')
    const gone = path.join(tmp, 'gone')
    wallpaper(path.join(a, '1'))
    wallpaper(path.join(a, '.staging'))
    fs.mkdirSync(path.join(a, 'incomplete'))
    wallpaper(path.join(b, '1'))
    wallpaper(path.join(b, '2'))

    const { found, mounted } = await findLocalWallpapers([a, gone, b])
    expect(mounted).toEqual([a, b])
    expect(found.sort((x, y) => x.id.localeCompare(y.id))).toEqual([
      { id: '1', localPath: path.join(a, '1') },
      { id: '2', localPath: path.join(b, '2') }
    ])
  })
})

describe('copies of a published wallpaper', () => {
  it('keep the entries their folders already have, whichever comes first', async () => {
    const root = path.join(tmp, 'copies')
    for (const name of ['A copy', 'Mine', 'New copy']) wallpaper(path.join(root, name), { workshopid: '123' })
    const known = new Map([[path.join(root, 'A copy'), '123'], [path.join(root, 'Mine'), 'Mine']])
    const { found } = await findLocalWallpapers([root], known)
    expect(found).toEqual([
      { id: '123', localPath: path.join(root, 'A copy') },
      { id: 'Mine', localPath: path.join(root, 'Mine') }
    ])
  })
})

describe('localIdsByPath', () => {
  it('maps the folder of every local entry to the id it was imported under', () => {
    const ids = localIdsByPath({
      mine: { id: 'mine', source: 'local', localPath: '/lib/mine' },
      '55': { id: '55', source: 'workshop', localPath: '/steam/55' },
      bare: { id: 'bare', source: 'local' }
    })
    expect([...ids]).toEqual([['/lib/mine', 'mine']])
  })
})
