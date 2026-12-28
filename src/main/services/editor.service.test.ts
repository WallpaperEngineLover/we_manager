import { EventEmitter } from 'events'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  engine: undefined as string | undefined,
  assets: undefined as string | undefined,
  flatpak: false,
  packaged: false,
  which: undefined as string | undefined,
  appImage: undefined as string | undefined,
  spawned: [] as { file: string; args: string[]; env: NodeJS.ProcessEnv }[],
  spawnMode: 'ok' as 'ok' | 'error' | 'real',
  unref: vi.fn<() => void>()
}))

vi.mock('electron', () => ({ app: { get isPackaged() { return m.packaged } } }))
vi.mock('child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('child_process')>()
  return {
    ...actual,
    spawn: (bash: string, [norc, flag, script, file, ...args]: string[], opts: { env: NodeJS.ProcessEnv }) => {
      if (m.spawnMode === 'real') return actual.spawn(bash, [norc, flag, script, file, ...args], opts)
      m.spawned.push({ file, args, env: opts.env })
      const child = new EventEmitter() as EventEmitter & { unref: () => void }
      child.unref = m.unref
      setImmediate(() => (m.spawnMode === 'ok' ? child.emit('exit', 0, null) : child.emit('error', new Error('ENOENT'))))
      return child
    }
  }
})
vi.mock('./lwe-binary', () => ({ findLweBinary: () => m.engine, findWeAssetsDir: () => m.assets }))
vi.mock('../utils/flatpak', () => ({ isFlatpak: () => m.flatpak }))
vi.mock('../utils/platform', () => ({ findCommand: () => m.which, runningAppImage: () => m.appImage }))

const editor = await import('./editor.service')

const envBefore = { ...process.env }
let dir: string

function makeEditor(where: string): string {
  const file = path.join(where, 'lwe-editor')
  fs.writeFileSync(file, '#!/bin/sh\n')
  fs.chmodSync(file, 0o755)
  return file
}

beforeEach(() => {
  vi.clearAllMocks()
  process.env = { ...envBefore }
  delete process.env.APPIMAGE
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ed-'))
  m.engine = path.join(dir, 'linux-wallpaperengine')
  fs.writeFileSync(m.engine, '')
  m.assets = undefined
  m.flatpak = false
  m.packaged = false
  m.which = undefined
  m.appImage = undefined
  m.spawned = []
  m.spawnMode = 'ok'
})

describe('findEditorBinary', () => {
  it('finds the editor next to the engine', () => {
    const file = makeEditor(dir)
    expect(editor.findEditorBinary()).toBe(file)
  })

  it('follows a link to the engine', () => {
    const real = fs.mkdtempSync(path.join(os.tmpdir(), 'ed-real-'))
    fs.writeFileSync(path.join(real, 'linux-wallpaperengine'), '')
    const file = makeEditor(real)
    m.engine = path.join(dir, 'lwe-link')
    fs.symlinkSync(path.join(real, 'linux-wallpaperengine'), m.engine)
    expect(editor.findEditorBinary()).toBe(file)
  })

  it('ignores a file that cannot be run', () => {
    fs.writeFileSync(path.join(dir, 'lwe-editor'), '')
    expect(editor.findEditorBinary()).toBeUndefined()
  })

  it('falls back to the PATH, but not inside a Flatpak', () => {
    m.which = '/usr/bin/lwe-editor'
    expect(editor.findEditorBinary()).toBe('/usr/bin/lwe-editor')
    m.flatpak = true
    expect(editor.findEditorBinary()).toBeUndefined()
  })
})

describe('getEditorStatus', () => {
  it('says what is installed', () => {
    expect(editor.getEditorStatus()).toEqual({ installed: false, engineInstalled: true })
    const file = makeEditor(dir)
    expect(editor.getEditorStatus()).toEqual({ installed: true, path: file, engineInstalled: true })
    m.engine = undefined
    m.which = '/x/lwe-editor'
    expect(editor.getEditorStatus()).toMatchObject({ engineInstalled: false })
  })
})

describe('launchEditor', () => {
  it('refuses without an editor', async () => {
    await expect(editor.launchEditor()).resolves.toMatchObject({ ok: false })
    expect(m.spawned).toEqual([])
  })

  it('starts it detached with the engine and assets, and lets it find this program', async () => {
    const file = makeEditor(dir)
    m.assets = '/assets'
    m.appImage = '/apps/we.AppImage'
    process.env.ELECTRON_RUN_AS_NODE = '1'
    await expect(editor.launchEditor()).resolves.toEqual({ ok: true })
    expect(m.spawned[0].file).toBe(file)
    expect(m.spawned[0].args).toEqual(['--engine', m.engine, '--assets', '/assets'])
    expect(m.spawned[0].env.LWE_WE_MANAGER).toBe('/apps/we.AppImage')
    expect(m.spawned[0].env.ELECTRON_RUN_AS_NODE).toBeUndefined()
    expect(m.unref).toHaveBeenCalled()
  })

  it('keeps a program path the caller already set, and knows packaged builds', async () => {
    makeEditor(dir)
    process.env.LWE_WE_MANAGER = '/mine'
    await editor.launchEditor()
    expect(m.spawned[0].env.LWE_WE_MANAGER).toBe('/mine')
    delete process.env.LWE_WE_MANAGER
    m.packaged = true
    process.env.APPIMAGE = '/apps/terminal.AppImage'
    await editor.launchEditor()
    expect(m.spawned[1].env.LWE_WE_MANAGER).toBe(process.execPath)
  })

  it('reports a start that fails', async () => {
    makeEditor(dir)
    m.spawnMode = 'error'
    await expect(editor.launchEditor()).resolves.toEqual({ ok: false, message: 'ENOENT' })
  })

  it('counts one that is still running after a moment as started', async () => {
    fs.writeFileSync(makeEditor(dir), '#!/bin/sh\nexec sleep 3\n')
    m.spawnMode = 'real'
    await expect(editor.launchEditor()).resolves.toEqual({ ok: true })
  })

  it.each([
    ['that ends at once', '#!/bin/sh\nexit 3\n', /^exit code 3$/],
    ['that crashes', '#!/bin/sh\nkill -ABRT $$\n', /^killed by SIGABRT$/],
    ['without its libraries', '#!/bin/sh\necho "lwe-editor: libQt6Widgets.so.6: cannot open shared object file" >&2\nexit 127\n', /libQt6Widgets\.so\.6/],
    ['whose program is missing', '#!/no/such/program\n', /ENOENT/]
  ])('says why it did not start: one %s', async (_what, script, message) => {
    fs.writeFileSync(makeEditor(dir), script)
    m.spawnMode = 'real'
    const result = await editor.launchEditor()
    expect(result.ok).toBe(false)
    expect(result.message).toMatch(message)
  })
})
