import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { findForeignEntry, isTreeLocked, setTreeWritable } from './workshopLock'
import {
  WorkshopLockedError,
  isInLockedWorkshop,
  isWorkshopLocked,
  removeWallpaperDir,
  replaceWallpaperDir,
  setLockedRoot,
  setLockedRoots
} from './workshopLockState'

let tmp: string

function makeItem(id: string): string {
  const dir = path.join(tmp, id)
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'project.json'), '{}')
  fs.writeFileSync(path.join(dir, 'assets', 'scene.pkg'), 'data')
  return dir
}

const modeOf = (p: string): number => fs.statSync(p).mode & 0o777

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'workshop-lock-'))
})

afterEach(async () => {
  await setTreeWritable(tmp, true)
  fs.rmSync(tmp, { recursive: true, force: true })
  setLockedRoot(null)
})

describe.skipIf(process.getuid?.() === 0)('setTreeWritable', () => {
  it('stops items from being removed, replaced or filled', async () => {
    const item = makeItem('111')
    const result = await setTreeWritable(tmp, false)

    expect(result.failed).toBe(0)
    expect(result.changed).toBe(5)
    expect(() => fs.rmSync(item, { recursive: true })).toThrow(/EACCES/)
    expect(() => fs.unlinkSync(path.join(item, 'project.json'))).toThrow(/EACCES/)
    expect(() => fs.renameSync(item, path.join(tmp, '.reverify-111'))).toThrow(/EACCES/)
    expect(() => fs.mkdirSync(path.join(tmp, '222'))).toThrow(/EACCES/)
    expect(() => fs.writeFileSync(path.join(item, 'project.json'), 'x')).toThrow(/EACCES/)
    expect(() => fs.writeFileSync(path.join(item, 'assets', 'new.bin'), 'x')).toThrow(/EACCES/)
    expect(fs.readFileSync(path.join(item, 'assets', 'scene.pkg'), 'utf8')).toBe('data')
    expect(fs.existsSync(item)).toBe(true)
  })

  it('gives the owner write access back and keeps the other bits', async () => {
    const item = makeItem('111')
    fs.chmodSync(path.join(item, 'project.json'), 0o640)
    await setTreeWritable(tmp, false)
    expect(modeOf(path.join(item, 'project.json'))).toBe(0o440)

    const result = await setTreeWritable(tmp, true)
    expect(result.failed).toBe(0)
    expect(modeOf(path.join(item, 'project.json'))).toBe(0o640)
    expect(modeOf(item) & 0o200).toBe(0o200)
    fs.rmSync(item, { recursive: true })
    expect(fs.existsSync(item)).toBe(false)
  })

  it('hands group and other write bits back exactly as they were', async () => {
    const item = makeItem('111')
    const file = path.join(item, 'project.json')
    fs.chmodSync(item, 0o775)
    fs.chmodSync(file, 0o664)
    await setTreeWritable(tmp, false)
    expect(modeOf(file)).toBe(0o464)
    await setTreeWritable(tmp, true)
    expect(modeOf(item)).toBe(0o775)
    expect(modeOf(file)).toBe(0o664)
  })

  it('walks several folders at once', async () => {
    for (let i = 0; i < 24; i++) makeItem(String(100 + i))
    const real = fs.promises.lstat
    let running = 0
    let peak = 0
    const spy = vi.spyOn(fs.promises, 'lstat').mockImplementation(async (...args: Parameters<typeof real>) => {
      running++
      peak = Math.max(peak, running)
      await new Promise((resolve) => setTimeout(resolve, 3))
      running--
      return real(...args)
    })
    try {
      await setTreeWritable(tmp, false)
    } finally {
      spy.mockRestore()
    }
    expect(peak).toBeGreaterThan(1)
  })

  it('does nothing the second time', async () => {
    makeItem('111')
    await setTreeWritable(tmp, false)
    expect((await setTreeWritable(tmp, false)).changed).toBe(0)
    await setTreeWritable(tmp, true)
    expect((await setTreeWritable(tmp, true)).changed).toBe(0)
  })

  it('leaves symlinks and what they point at alone', async () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'workshop-outside-'))
    try {
      const item = makeItem('111')
      fs.symlinkSync(outside, path.join(item, 'link'))
      await setTreeWritable(tmp, false)
      expect(modeOf(outside) & 0o200).toBe(0o200)
    } finally {
      fs.rmSync(outside, { recursive: true, force: true })
    }
  })

  it('reports a missing root', async () => {
    const result = await setTreeWritable(path.join(tmp, 'missing'), false)
    expect(result.failed).toBe(1)
    expect(result.firstError).toContain('missing')
  })
})

describe.skipIf(process.getuid?.() === 0)('isTreeLocked', () => {
  it('follows the folder mode', async () => {
    makeItem('111')
    expect(await isTreeLocked(tmp)).toBe(false)
    await setTreeWritable(tmp, false)
    expect(await isTreeLocked(tmp)).toBe(true)
    expect(await isTreeLocked(path.join(tmp, 'nope'))).toBe(false)
  })
})

describe('locked root', () => {
  it('knows what is inside', () => {
    expect(isWorkshopLocked()).toBe(false)
    expect(isInLockedWorkshop('/steam/content/431960/123')).toBe(false)

    setLockedRoot('/steam/content/431960/')
    expect(isWorkshopLocked()).toBe(true)
    expect(isInLockedWorkshop('/steam/content/431960')).toBe(true)
    expect(isInLockedWorkshop('/steam/content/431960/123/project.json')).toBe(true)
    expect(isInLockedWorkshop('/steam/content/431960-other/123')).toBe(false)
    expect(isInLockedWorkshop('/steam/content/431960/../9/123')).toBe(false)
    expect(isInLockedWorkshop('/home/me/backups/123')).toBe(false)
  })

  it('guards two folders while the workshop path changes', () => {
    setLockedRoots(['/old/content', '/new/content'])
    expect(isInLockedWorkshop('/old/content/1')).toBe(true)
    expect(isInLockedWorkshop('/new/content/1')).toBe(true)
    expect(isInLockedWorkshop('/other/1')).toBe(false)
    setLockedRoot(null)
    expect(isWorkshopLocked()).toBe(false)
  })
})

describe('findForeignEntry on a Steam content folder', () => {
  it('refuses the folder that holds one numeric folder per game', async () => {
    const content = path.join(tmp, 'steamapps', 'workshop', 'content')
    fs.mkdirSync(path.join(content, '431960', '123'), { recursive: true })
    fs.mkdirSync(path.join(content, '570', '456'), { recursive: true })
    expect(await findForeignEntry(content)).toBe('431960')
  })

  it('accepts the Wallpaper Engine folder inside it', async () => {
    const folder = path.join(tmp, 'steamapps', 'workshop', 'content', '431960')
    fs.mkdirSync(path.join(folder, '123'), { recursive: true })
    expect(await findForeignEntry(folder)).toBeNull()
  })
})

describe('removeWallpaperDir and replaceWallpaperDir', () => {
  let base = ''

  beforeEach(() => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-dir-'))
  })

  afterEach(() => {
    setLockedRoot(null)
    fs.rmSync(base, { recursive: true, force: true })
  })

  it('removes a folder while nothing is locked', async () => {
    const dir = path.join(base, '1')
    fs.mkdirSync(dir)
    await removeWallpaperDir(dir)
    expect(fs.existsSync(dir)).toBe(false)
  })

  it('refuses a folder inside the locked root and leaves it alone', async () => {
    const dir = path.join(base, '1')
    fs.mkdirSync(dir)
    setLockedRoot(base)
    await expect(removeWallpaperDir(dir)).rejects.toBeInstanceOf(WorkshopLockedError)
    expect(fs.existsSync(dir)).toBe(true)
  })

  it('goes ahead inside the locked root when told to ignore the lock', async () => {
    const dir = path.join(base, '4')
    const stash = path.join(base, '.reverify-4')
    fs.mkdirSync(dir)
    fs.mkdirSync(stash)
    setLockedRoot(base)
    await replaceWallpaperDir(dir, stash, true)
    expect(fs.existsSync(stash)).toBe(false)
    await removeWallpaperDir(dir, true)
    expect(fs.existsSync(dir)).toBe(false)
  })

  it('has nothing to refuse when the folder is already gone', async () => {
    setLockedRoot(base)
    await expect(removeWallpaperDir(path.join(base, '2'))).resolves.toBeUndefined()
  })

  it('swaps a folder for its replacement, or refuses while locked', async () => {
    const dir = path.join(base, '3')
    const stash = path.join(base, '.reverify-3')
    fs.mkdirSync(dir)
    fs.mkdirSync(stash)
    fs.writeFileSync(path.join(stash, 'project.json'), 'old')
    setLockedRoot(base)
    await expect(replaceWallpaperDir(dir, stash)).rejects.toBeInstanceOf(WorkshopLockedError)
    expect(fs.existsSync(stash)).toBe(true)
    setLockedRoot(null)
    await replaceWallpaperDir(dir, stash)
    expect(fs.readFileSync(path.join(dir, 'project.json'), 'utf8')).toBe('old')
    expect(fs.existsSync(stash)).toBe(false)
  })
})
