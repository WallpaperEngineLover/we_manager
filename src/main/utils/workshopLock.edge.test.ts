import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { findForeignEntry, isTreeLocked, setTreeWritable } from './workshopLock'

let tmp = ''

function item(id: string, files = 3): void {
  fs.mkdirSync(path.join(tmp, id, 'assets'), { recursive: true })
  fs.writeFileSync(path.join(tmp, id, 'project.json'), '{}')
  for (let i = 0; i < files; i++) fs.writeFileSync(path.join(tmp, id, 'assets', `f${i}.bin`), 'x')
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'workshop-lock-edge-'))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(async () => {
  vi.restoreAllMocks()
  await setTreeWritable(tmp, true)
  fs.rmSync(tmp, { recursive: true, force: true })
})

// chmod on a root-owned entry fails with EPERM for the owner, which is simulated per path
function refuse(match: (target: string) => boolean): void {
  const real = fs.promises.chmod.bind(fs.promises)
  vi.spyOn(fs.promises, 'chmod').mockImplementation(async (target, mode) => {
    if (match(String(target))) throw Object.assign(new Error(`EPERM: operation not permitted, chmod '${String(target)}'`), { code: 'EPERM' })
    return real(target, mode)
  })
}

describe.skipIf(process.getuid?.() === 0)('entries that cannot be changed (owned by root after a sudo run)', () => {
  it('are skipped, counted and the rest is still locked', async () => {
    for (let i = 0; i < 20; i++) item(String(100 + i))
    refuse((t) => /\/(105|110|115)$/.test(t))
    const result = await setTreeWritable(tmp, false)

    expect(result.failed).toBe(3)
    expect(result.firstError).toMatch(/EPERM/)
    expect(result.changed).toBeGreaterThan(17 * 5)
    expect(fs.statSync(path.join(tmp, '100')).mode & 0o200).toBe(0)
    expect(fs.statSync(path.join(tmp, '119', 'assets', 'f0.bin')).mode & 0o200).toBe(0)
    expect(fs.statSync(path.join(tmp, '105')).mode & 0o200).not.toBe(0)
  })

  it('are named in the log, one line each', async () => {
    for (let i = 0; i < 5; i++) item(String(200 + i))
    refuse((t) => t.endsWith('201') || t.endsWith('203'))
    await setTreeWritable(tmp, false)
    const lines = vi.mocked(console.warn).mock.calls.map((c) => String(c[0]))
    expect(lines.filter((l) => l.includes('[WorkshopLock] Skipped'))).toHaveLength(2)
    expect(lines.some((l) => l.includes('201'))).toBe(true)
    expect(lines.some((l) => l.includes('203'))).toBe(true)
  })

  it('do not flood the log when hundreds fail', async () => {
    for (let i = 0; i < 80; i++) item(String(300 + i), 0)
    refuse((t) => t.endsWith('project.json'))
    const result = await setTreeWritable(tmp, false)
    expect(result.failed).toBe(80)
    const lines = vi.mocked(console.warn).mock.calls.filter((c) => String(c[0]).includes('Skipped'))
    expect(lines.length).toBe(30)
  })

  it('stay as they were when the folder is unlocked again', async () => {
    item('400')
    item('401')
    refuse((t) => t.endsWith('401'))
    await setTreeWritable(tmp, false)
    vi.restoreAllMocks()
    const result = await setTreeWritable(tmp, true)
    expect(result.failed).toBe(0)
    expect(fs.statSync(path.join(tmp, '400')).mode & 0o200).not.toBe(0)
    expect(fs.statSync(path.join(tmp, '401')).mode & 0o200).not.toBe(0)
  })
})

describe.skipIf(process.getuid?.() === 0)('walking the tree', () => {
  it('locks and unlocks thousands of entries with matching counts', async () => {
    for (let i = 0; i < 600; i++) item(String(1000 + i), 4)
    const locked = await setTreeWritable(tmp, false)
    expect(locked).toMatchObject({ changed: 1 + 600 * 2 + 600 + 600 * 4, failed: 0 })
    expect(await isTreeLocked(tmp)).toBe(true)
    const again = await setTreeWritable(tmp, false)
    expect(again).toMatchObject({ changed: 0, failed: 0 })
    const unlocked = await setTreeWritable(tmp, true)
    expect(unlocked).toMatchObject({ changed: locked.changed, failed: 0 })
    expect(await isTreeLocked(tmp)).toBe(false)
  }, 60000)

  it('only counts what really changes when part of the tree is locked already', async () => {
    item('1')
    item('2')
    fs.chmodSync(path.join(tmp, '1', 'project.json'), 0o444)
    const result = await setTreeWritable(tmp, false)
    expect(result.changed).toBe(1 + 2 * 2 + 2 + 2 * 3 - 1)
  })

  it('keeps the execute bits and every other mode bit', async () => {
    item('1')
    fs.chmodSync(path.join(tmp, '1', 'assets', 'f0.bin'), 0o755)
    fs.chmodSync(path.join(tmp, '1', 'assets', 'f1.bin'), 0o640)
    await setTreeWritable(tmp, false)
    expect(fs.statSync(path.join(tmp, '1', 'assets', 'f0.bin')).mode & 0o7777).toBe(0o555)
    expect(fs.statSync(path.join(tmp, '1', 'assets', 'f1.bin')).mode & 0o7777).toBe(0o440)
    await setTreeWritable(tmp, true)
    expect(fs.statSync(path.join(tmp, '1', 'assets', 'f0.bin')).mode & 0o7777).toBe(0o755)
    expect(fs.statSync(path.join(tmp, '1', 'assets', 'f1.bin')).mode & 0o7777).toBe(0o640)
  })

  it('handles dot folders, odd names and deep nesting', async () => {
    item('.reverify-1')
    const odd = path.join(tmp, '2', 'sp ace', 'ünï-cödé', '-dash')
    fs.mkdirSync(odd, { recursive: true })
    fs.writeFileSync(path.join(odd, 'new\nline.txt'), 'x')
    let deep = path.join(tmp, '3')
    for (let i = 0; i < 60; i++) deep = path.join(deep, 'd')
    fs.mkdirSync(deep, { recursive: true })
    fs.writeFileSync(path.join(deep, 'leaf'), 'x')

    const locked = await setTreeWritable(tmp, false)
    expect(locked.failed).toBe(0)
    expect(fs.statSync(path.join(odd, 'new\nline.txt')).mode & 0o200).toBe(0)
    expect(fs.statSync(path.join(deep, 'leaf')).mode & 0o200).toBe(0)
    expect(fs.statSync(path.join(tmp, '.reverify-1', 'project.json')).mode & 0o200).toBe(0)
    expect((await setTreeWritable(tmp, true)).failed).toBe(0)
  })

  it('does not fail on a broken symlink and does not follow one out of the tree', async () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'workshop-lock-outside-'))
    try {
      fs.writeFileSync(path.join(outside, 'keep.txt'), 'x')
      item('1')
      fs.symlinkSync(path.join(tmp, 'gone'), path.join(tmp, '1', 'broken'))
      fs.symlinkSync(outside, path.join(tmp, '1', 'out'))
      const result = await setTreeWritable(tmp, false)
      expect(result.failed).toBe(0)
      expect(fs.statSync(path.join(outside, 'keep.txt')).mode & 0o200).not.toBe(0)
      expect(fs.statSync(outside).mode & 0o200).not.toBe(0)
    } finally {
      fs.rmSync(outside, { recursive: true, force: true })
    }
  })

  it('reports a folder it cannot list and goes on with the others', async () => {
    item('1')
    item('2')
    fs.chmodSync(path.join(tmp, '1', 'assets'), 0o000)
    const result = await setTreeWritable(tmp, false)
    fs.chmodSync(path.join(tmp, '1', 'assets'), 0o755)
    expect(result.failed).toBeGreaterThanOrEqual(1)
    expect(result.firstError).toMatch(/EACCES/)
    expect(fs.statSync(path.join(tmp, '2', 'project.json')).mode & 0o200).toBe(0)
  })

  it('does nothing for a plain file as the root', async () => {
    const file = path.join(tmp, 'file.txt')
    fs.writeFileSync(file, 'x')
    expect(await setTreeWritable(file, false)).toEqual({ changed: 0, failed: 0 })
    expect(fs.statSync(file).mode & 0o200).not.toBe(0)
  })
})

describe('findForeignEntry', () => {
  it('accepts item folders, symlinks to them and dot names', async () => {
    item('111')
    item('.reverify-222')
    fs.symlinkSync(path.join(tmp, '111'), path.join(tmp, '333'))
    expect(await findForeignEntry(tmp)).toBeNull()
  })

  it('accepts an empty folder', async () => {
    expect(await findForeignEntry(tmp)).toBeNull()
  })

  it('names the first entry that is not an item', async () => {
    item('111')
    fs.mkdirSync(path.join(tmp, 'steamapps'))
    expect(await findForeignEntry(tmp)).toBe('steamapps')
  })

  it('treats numbers that are files, or only start with digits, as foreign', async () => {
    fs.writeFileSync(path.join(tmp, '123'), 'x')
    expect(await findForeignEntry(tmp)).toBe('123')
    fs.rmSync(path.join(tmp, '123'))
    fs.mkdirSync(path.join(tmp, '123abc'))
    expect(await findForeignEntry(tmp)).toBe('123abc')
  })

  it('throws for a folder that does not exist', async () => {
    await expect(findForeignEntry(path.join(tmp, 'nope'))).rejects.toThrow(/ENOENT/)
  })
})

describe('isTreeLocked', () => {
  it('is false for a plain file', async () => {
    const file = path.join(tmp, 'f')
    fs.writeFileSync(file, 'x')
    fs.chmodSync(file, 0o444)
    expect(await isTreeLocked(file)).toBe(false)
  })
})
