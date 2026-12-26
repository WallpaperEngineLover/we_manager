import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../i18n', () => ({ uiLanguage: () => 'en', t: (key: string) => key }))
const we = vi.hoisted(() => ({ assets: undefined as string | undefined }))
vi.mock('./lwe-binary', () => ({ findWeAssetsDir: () => we.assets }))

const { withPropertyLayout } = await import('./property-layout')

const dirs: string[] = []
afterEach(() => { for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }) })

function project(text: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wem-layout-'))
  dirs.push(dir)
  fs.writeFileSync(path.join(dir, 'project.json'), text)
  return dir
}

describe('withPropertyLayout', () => {
  it('adds the project\'s layout rows, a BOM and trailing commas allowed', async () => {
    const dir = project('﻿{"general": {"properties": {"a": {"type": "bool", "order": 2}, "d": {"type": "divider", "order": 1, "text": "Hi"},},}}')
    const list = await withPropertyLayout(dir, [{ name: 'a', type: 'boolean', value: '1' }])
    expect(list.map((row) => [row.name, row.type])).toEqual([['d', 'divider'], ['a', 'boolean']])
    expect(list[0].layout?.html).toBe('Hi')
  })

  it('finds Wallpaper Engine\'s own strings once it is there', async () => {
    const dir = project('{"general": {"properties": {"d": {"type": "divider", "text": "ui_hello"}}}}')
    const html = async () => (await withPropertyLayout(dir, []))[0].layout?.html
    expect(await html()).toBe('ui_hello')
    const install = fs.mkdtempSync(path.join(os.tmpdir(), 'wem-layout-'))
    dirs.push(install)
    we.assets = path.join(install, 'assets')
    expect(await html()).toBe('ui_hello')
    fs.mkdirSync(path.join(install, 'locale'))
    fs.writeFileSync(path.join(install, 'locale', 'ui_en-us.json'), '{"ui_hello": "Hello"}')
    expect(await html()).toBe('Hello')
  })

  it('resolves images inside the wallpaper folder', async () => {
    const dir = project('{"general": {"properties": {"i": {"type": "image", "image": "assets/sub/x.png"}}}}')
    const [image] = await withPropertyLayout(dir, [])
    expect(image.layout?.imagePath).toBe(path.join(dir, 'assets', 'sub', 'x.png'))
  })

  it('takes the rows and the order of the wallpaper a preset builds on', async () => {
    const library = fs.mkdtempSync(path.join(os.tmpdir(), 'wem-layout-'))
    dirs.push(library)
    const write = (id: string, text: string) => {
      fs.mkdirSync(path.join(library, id))
      fs.writeFileSync(path.join(library, id, 'project.json'), text)
    }
    write('42', '{"file": "scene.json", "general": {"properties": {"a": {"type": "bool", "order": 3}, "z": {"type": "bool", "order": 1}, "i": {"type": "image", "order": 2, "image": "assets/x.png"}}}}')
    write('43', '{"file": "", "dependency": "42", "preset": {"a": true}}')
    const engine = [{ name: 'a', type: 'boolean' as const, value: '1' }, { name: 'z', type: 'boolean' as const, value: '0' }]
    const list = await withPropertyLayout(path.join(library, '43'), engine)
    expect(list.map((row) => row.name)).toEqual(['z', 'i', 'a'])
    expect(list[1].layout?.imagePath).toBe(path.join(library, '42', 'assets', 'x.png'))
    write('44', '{"dependency": 41}')
    await expect(withPropertyLayout(path.join(library, '44'), engine)).resolves.toBe(engine)
  })

  it('returns the engine list as it is without a readable project.json', async () => {
    const engine = [{ name: 'a', type: 'boolean' as const, value: '1' }]
    await expect(withPropertyLayout('/nonexistent/wallpaper', engine)).resolves.toBe(engine)
    await expect(withPropertyLayout(project('not json'), engine)).resolves.toBe(engine)
  })
})
