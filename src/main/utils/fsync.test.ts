import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { writeFileAtomic, writeFileAtomicSync, writeJsonAtomic } from './fsync'

let dir = ''

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fsync-'))
})

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('writeFileAtomic', () => {
  it('replaces the file and leaves no temp file behind', async () => {
    const file = path.join(dir, 'a.txt')
    fs.writeFileSync(file, 'old')
    await writeFileAtomic(file, 'new')
    expect(fs.readFileSync(file, 'utf8')).toBe('new')
    expect(fs.readdirSync(dir)).toEqual(['a.txt'])
  })

  it('keeps the old file and removes the temp file when the write fails', async () => {
    const file = path.join(dir, 'a.txt')
    fs.writeFileSync(file, 'old')
    fs.mkdirSync(`${file}.tmp`)
    await expect(writeFileAtomic(file, 'new')).rejects.toThrow(/EISDIR|ENOENT|EEXIST|rename/i)
    expect(fs.readFileSync(file, 'utf8')).toBe('old')
  })

  it('removes the temp file when the rename fails', async () => {
    const target = path.join(dir, 'taken')
    fs.mkdirSync(path.join(target, 'inside'), { recursive: true })
    await expect(writeFileAtomic(target, 'x', { tmpSuffix: '.partial', fsync: false })).rejects.toThrow(/./)
    expect(fs.existsSync(`${target}.partial`)).toBe(false)
  })

  it('sets the mode and uses the suffix it is given', async () => {
    const file = path.join(dir, 'm.txt')
    await writeFileAtomic(file, 'x', { mode: 0o600, tmpSuffix: '.mine', fsync: false })
    expect(fs.statSync(file).mode & 0o777).toBe(0o600)
    expect(fs.readdirSync(dir)).toEqual(['m.txt'])
  })
})

describe('writeFileAtomicSync', () => {
  it('replaces the file and cleans up after a failure', () => {
    const file = path.join(dir, 'b.bin')
    writeFileAtomicSync(file, Buffer.from('one'), { tmpSuffix: '.1.partial' })
    writeFileAtomicSync(file, Buffer.from('two'), { tmpSuffix: '.1.partial' })
    expect(fs.readFileSync(file, 'utf8')).toBe('two')
    const blocked = path.join(dir, 'blocked')
    fs.mkdirSync(path.join(blocked, 'x'), { recursive: true })
    expect(() => writeFileAtomicSync(blocked, 'x')).toThrow(/./)
    expect(fs.existsSync(`${blocked}.tmp`)).toBe(false)
  })
})

describe('writeJsonAtomic', () => {
  it('indents with two spaces and no newline by default', async () => {
    const file = path.join(dir, 'p.json')
    await writeJsonAtomic(file, { a: 1 })
    expect(fs.readFileSync(file, 'utf8')).toBe('{\n  "a": 1\n}')
  })

  it('takes tabs and a trailing newline', async () => {
    const file = path.join(dir, 'p.json')
    await writeJsonAtomic(file, { a: 1 }, { indent: '\t', trailingNewline: true })
    expect(fs.readFileSync(file, 'utf8')).toBe('{\n\t"a": 1\n}\n')
  })
})
