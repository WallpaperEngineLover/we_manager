import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { exists, isDir, listFilesWithSizes } from './fsutil'

let dir = ''

function put(rel: string, content: string): void {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
  fs.writeFileSync(path.join(dir, rel), content)
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fsutil-'))
})

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('exists and isDir', () => {
  it('tell files, folders and nothing apart', async () => {
    put('f.txt', 'x')
    expect(await exists(path.join(dir, 'f.txt'))).toBe(true)
    expect(await exists(path.join(dir, 'nope'))).toBe(false)
    expect(await isDir(dir)).toBe(true)
    expect(await isDir(path.join(dir, 'f.txt'))).toBe(false)
    expect(await isDir(path.join(dir, 'nope'))).toBe(false)
  })
})

describe('listFilesWithSizes', () => {
  beforeEach(() => {
    put('project.json', '{}')
    put('a/b/c.bin', '12345')
    put('shaders/blobs/x.dxs', 'blob')
    put('shaders/own.frag', 'f')
  })

  it('lists every file with its size', async () => {
    const files = await listFilesWithSizes(dir)
    expect(files.map((f) => [f.relPath, f.size]).sort()).toEqual([
      [path.join('a', 'b', 'c.bin'), 5],
      ['project.json', 2],
      [path.join('shaders', 'blobs', 'x.dxs'), 4],
      [path.join('shaders', 'own.frag'), 1]
    ])
  })

  it('leaves out the shader cache on request', async () => {
    const names = (await listFilesWithSizes(dir, { skipShaderCache: true })).map((f) => f.relPath)
    expect(names).not.toContain(path.join('shaders', 'blobs', 'x.dxs'))
    expect(names).toContain(path.join('shaders', 'own.frag'))
  })

  it('fails on a folder that cannot be read unless it is lenient', async () => {
    const missing = path.join(dir, 'missing')
    await expect(listFilesWithSizes(missing)).rejects.toThrow(/ENOENT/)
    expect(await listFilesWithSizes(missing, { lenient: true })).toEqual([])
  })
})
