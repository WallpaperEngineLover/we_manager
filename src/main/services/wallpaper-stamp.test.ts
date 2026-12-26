import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ dir: '', language: 'en', assets: undefined as string | undefined }))
vi.mock('../i18n', () => ({ uiLanguage: () => h.language }))
vi.mock('./lwe-binary', () => ({ getLweBinaryPath: () => `${h.dir}/engine`, findWeAssetsDir: () => h.assets }))

const { wallpaperStamp } = await import('./wallpaper-stamp')

const write = (name: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(h.dir, name)), { recursive: true })
  fs.writeFileSync(path.join(h.dir, name), text)
}

beforeEach(() => {
  h.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wem-stamp-'))
  h.language = 'en'
  h.assets = undefined
  write('engine', 'v1')
  write('a/project.json', '{"file":"movie.mp4","dependency":"42"}')
  write('a/movie.mp4', 'x')
  write('42/scene.pkg', 'x')
})
afterEach(() => { fs.rmSync(h.dir, { recursive: true, force: true }) })

it.each([
  ['the main file', () => { write('a/movie.mp4', 'longer') }],
  ['project.json', () => { write('a/project.json', '{"file":"movie.mp4","dependency":"42","title":"b"}') }],
  ['an unpacked scene', () => { write('a/scene.json', '{}') }],
  ['the wallpaper a preset builds on', () => { write('42/scene.pkg', 'longer') }],
  ['the engine', () => { write('engine', 'version 2') }],
  ['the assets of Wallpaper Engine', () => { h.assets = '/we/assets' }],
  ['the language', () => { h.language = 'de' }]
])('changes with %s', async (_what, change) => {
  const before = await wallpaperStamp(path.join(h.dir, 'a'))
  expect(await wallpaperStamp(path.join(h.dir, 'a'))).toBe(before)
  change()
  expect(await wallpaperStamp(path.join(h.dir, 'a'))).not.toBe(before)
})

it('works for a folder that is gone', async () => {
  expect(await wallpaperStamp(path.join(h.dir, 'nope'))).toContain('en')
})
