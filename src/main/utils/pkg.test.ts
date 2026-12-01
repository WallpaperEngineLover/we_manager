import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { parsePkgIndex, readPkgEntries, readPkgEntry } from './pkg'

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

describe('pkg', () => {
  it('reads one file out of a package', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pkg-'))
    dirs.push(dir)
    const file = path.join(dir, 'scene.pkg')
    fs.writeFileSync(file, makePkg({ 'a.txt': 'first', 'scene.json': '{"general":{}}' }))
    expect((await readPkgEntry(file, 'scene.json'))?.toString()).toBe('{"general":{}}')
    expect((await readPkgEntry(file, 'a.txt'))?.toString()).toBe('first')
    expect(await readPkgEntry(file, 'missing')).toBeNull()
  })

  it('handles an entry table bigger than the first read', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pkg-'))
    dirs.push(dir)
    const files: Record<string, string> = {}
    for (let i = 0; i < 3000; i++) files[`materials/some/long/path/texture_${i}.tex`] = 'x'
    files['scene.json'] = '{}'
    const file = path.join(dir, 'big.pkg')
    fs.writeFileSync(file, makePkg(files))
    expect((await readPkgEntry(file, 'scene.json'))?.toString()).toBe('{}')
  })

  it('rejects garbage', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pkg-'))
    dirs.push(dir)
    const file = path.join(dir, 'bad.pkg')
    fs.writeFileSync(file, Buffer.from([0xff, 0xff, 0xff, 0x7f, 1, 2, 3]))
    expect(await readPkgEntry(file, 'scene.json')).toBeNull()
  })

  it('refuses what is not a package or has a cut index', () => {
    expect(parsePkgIndex(Buffer.from('hello world'))).toBeNull()
    const pkg = makePkg({ 'a.txt': 'abc' })
    expect(parsePkgIndex(pkg)?.entries).toEqual([{ name: 'a.txt', offset: 0, size: 3 }])
    expect(parsePkgIndex(pkg.subarray(0, 12))).toBeNull()
  })

  it('reads the intact entries of a package whose last entry is cut off', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pkg-'))
    dirs.push(dir)
    const file = path.join(dir, 'cut.pkg')
    const pkg = makePkg({ 'scene.json': '{"ok":1}', 'tail.bin': 'abcdefgh' })
    fs.writeFileSync(file, pkg.subarray(0, pkg.length - 3))
    expect((await readPkgEntry(file, 'scene.json'))?.toString()).toBe('{"ok":1}')
    expect(await readPkgEntry(file, 'tail.bin')).toBeNull()
  })

  it('reads several entries with one open and leaves out the missing ones', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pkg-'))
    dirs.push(dir)
    const file = path.join(dir, 'scene.pkg')
    fs.writeFileSync(file, makePkg({ 'a.json': '{"a":1}', 'b.json': '{"b":2}', 'c.bin': 'zzz' }))
    const found = await readPkgEntries(file, ['a.json', 'b.json', 'nope.json'])
    expect([...found.keys()].sort()).toEqual(['a.json', 'b.json'])
    expect(found.get('b.json')?.toString()).toBe('{"b":2}')
    expect((await readPkgEntries('/nonexistent/scene.pkg', ['a.json'])).size).toBe(0)
  })

  it('does not read a file that is not there', async () => {
    expect(await readPkgEntry('/nonexistent/scene.pkg', 'scene.json')).toBeNull()
  })
})
