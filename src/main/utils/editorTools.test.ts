import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { installVideoCli, VIDEO_CLI_NAME } from './editorTools'

const dirs: string[] = []
const temp = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tools-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe('installVideoCli', () => {
  it('copies the tool where the editor looks and replaces it when the app ships a new one', () => {
    const root = temp()
    const source = path.join(root, 'shipped.mjs')
    const targetDir = path.join(root, 'data', 'we-manager', 'tools')
    fs.writeFileSync(source, 'export const v = 1')
    expect(installVideoCli(source, targetDir)).toBe(true)
    expect(fs.readFileSync(path.join(targetDir, VIDEO_CLI_NAME), 'utf8')).toBe('export const v = 1')
    fs.writeFileSync(source, 'export const v = 2')
    expect(installVideoCli(source, targetDir)).toBe(true)
    expect(fs.readFileSync(path.join(targetDir, VIDEO_CLI_NAME), 'utf8')).toBe('export const v = 2')
    expect(fs.readdirSync(targetDir)).toEqual([VIDEO_CLI_NAME])
  })

  it('leaves a current copy alone', () => {
    const root = temp()
    const source = path.join(root, 'shipped.mjs')
    const targetDir = path.join(root, 'tools')
    fs.writeFileSync(source, 'same')
    installVideoCli(source, targetDir)
    const before = fs.statSync(path.join(targetDir, VIDEO_CLI_NAME)).mtimeMs
    installVideoCli(source, targetDir)
    expect(fs.statSync(path.join(targetDir, VIDEO_CLI_NAME)).mtimeMs).toBe(before)
  })

  it('says no when the app has no tool to ship (a dev run before the first build)', () => {
    expect(installVideoCli(path.join(temp(), 'missing.mjs'), path.join(temp(), 'tools'))).toBe(false)
  })

  it('uses the data home next to the downloaded ffmpeg', () => {
    const saved = process.env.XDG_DATA_HOME
    const home = temp()
    const source = path.join(temp(), 'shipped.mjs')
    fs.writeFileSync(source, 'one')
    process.env.XDG_DATA_HOME = home
    try {
      expect(installVideoCli(source)).toBe(true)
      expect(fs.readFileSync(path.join(home, 'we-manager', 'tools', VIDEO_CLI_NAME), 'utf8')).toBe('one')
    } finally {
      if (saved === undefined) delete process.env.XDG_DATA_HOME
      else process.env.XDG_DATA_HOME = saved
    }
  })
})
