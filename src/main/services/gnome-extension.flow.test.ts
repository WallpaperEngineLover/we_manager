import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const UUID = 'linux-wallpaperengine@wallpaperenginelover.github.io'

const m = vi.hoisted(() => ({
  desktop: 'gnome',
  wayland: true,
  flatpak: false,
  enginePath: undefined as string | undefined,
  exec: vi.fn<(file: string, args: string[], opts: unknown) => Promise<{ stdout: string; stderr: string }>>(),
  infoState: 'State: ACTIVE',
  enableFails: false,
  enabledList: '@as []'
}))

vi.mock('../utils/platform', () => ({ detectDesktopEnv: () => m.desktop, isWaylandSession: () => m.wayland }))
vi.mock('../utils/flatpak', () => ({
  hostCommand: (c: string, a: string[]) => [c, a],
  isFlatpak: () => m.flatpak,
  toHostPath: (p: string) => `/host${p}`
}))
vi.mock('./lwe-binary', () => ({ getLweStatus: () => ({ installed: !!m.enginePath, path: m.enginePath }) }))
vi.mock('../i18n', () => ({ t: (k: string) => k }))
vi.mock('../utils/exec', () => ({ execFileAsync: (...a: Parameters<typeof m.exec>) => m.exec(...a) }))

const svc = await import('./gnome-extension.service')

const envBefore = { ...process.env }
let home: string

function writeExtension(dir: string, version: string) {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'metadata.json'), JSON.stringify({ 'version-name': version }))
}

beforeEach(() => {
  vi.clearAllMocks()
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'gn-'))
  process.env = { ...envBefore, XDG_DATA_HOME: path.join(home, 'share') }
  m.desktop = 'gnome'
  m.wayland = true
  m.flatpak = false
  m.infoState = 'State: ACTIVE'
  m.enableFails = false
  m.enabledList = '@as []'
  const engineDir = path.join(home, 'engine')
  fs.mkdirSync(engineDir, { recursive: true })
  fs.writeFileSync(path.join(engineDir, 'linux-wallpaperengine'), '')
  m.enginePath = path.join(engineDir, 'linux-wallpaperengine')
  m.exec.mockImplementation(async (_file, args) => {
    if (args[0] === 'info') return { stdout: m.infoState, stderr: '' }
    if (args[0] === 'enable' && m.enableFails) throw Object.assign(new Error('failed'), { stdout: '', stderr: 'no' })
    if (args[0] === 'get') return { stdout: m.enabledList, stderr: '' }
    return { stdout: '', stderr: '' }
  })
})

const userDir = () => path.join(home, 'share', 'gnome-shell', 'extensions', UUID)
const bundledDir = () => path.join(home, 'engine', 'gnome-shell-extension', UUID)

describe('getGnomeExtensionStatus', () => {
  it('is not needed outside GNOME on Wayland', async () => {
    m.desktop = 'kde'
    await expect(svc.getGnomeExtensionStatus()).resolves.toEqual({ needed: false, state: 'not-needed' })
    m.desktop = 'gnome'
    m.wayland = false
    await expect(svc.getGnomeExtensionStatus()).resolves.toMatchObject({ state: 'not-needed' })
  })

  it('is active when the shell says so', async () => {
    writeExtension(bundledDir(), '2')
    writeExtension(userDir(), '2')
    await expect(svc.getGnomeExtensionStatus()).resolves.toMatchObject({ state: 'active', bundled: true, bundledVersion: '2', installedVersion: '2' })
  })

  it('is outdated when the installed copy differs from the bundled one', async () => {
    writeExtension(bundledDir(), '3')
    writeExtension(userDir(), '2')
    await expect(svc.getGnomeExtensionStatus()).resolves.toMatchObject({ state: 'outdated' })
  })

  it('tells errors, disabled and missing apart', async () => {
    m.infoState = 'State: ERROR'
    await expect(svc.getGnomeExtensionStatus()).resolves.toMatchObject({ state: 'error', detail: 'State: ERROR' })
    m.infoState = 'State: INITIALIZED'
    await expect(svc.getGnomeExtensionStatus()).resolves.toMatchObject({ state: 'disabled' })
    m.infoState = ''
    await expect(svc.getGnomeExtensionStatus()).resolves.toMatchObject({ state: 'not-installed' })
    writeExtension(userDir(), '1')
    await expect(svc.getGnomeExtensionStatus()).resolves.toMatchObject({ state: 'needs-relogin' })
  })

  it('offers manual commands inside a Flatpak', async () => {
    m.flatpak = true
    writeExtension(bundledDir(), '2')
    const status = await svc.getGnomeExtensionStatus()
    expect(status.flatpakCommands?.[1]).toContain(`/host${bundledDir()}`)
  })

  it('uses the default data folder inside a Flatpak and survives a broken metadata file', async () => {
    m.flatpak = true
    fs.mkdirSync(bundledDir(), { recursive: true })
    fs.writeFileSync(path.join(bundledDir(), 'metadata.json'), '{bad')
    await expect(svc.getGnomeExtensionStatus()).resolves.toMatchObject({ bundled: true })
  })
})

describe('installGnomeExtension', () => {
  it('needs the folder that ships with the engine', async () => {
    const result = await svc.installGnomeExtension()
    expect(result).toMatchObject({ ok: false, message: 'gnome.noFolder' })
  })

  it('copies the extension, makes the helper runnable and enables it', async () => {
    writeExtension(bundledDir(), '2')
    fs.writeFileSync(path.join(bundledDir(), 'linux-wallpaperengine-gnome-helper'), '#!/bin/sh')
    const result = await svc.installGnomeExtension()
    expect(result.ok).toBe(true)
    expect(fs.existsSync(path.join(userDir(), 'metadata.json'))).toBe(true)
    expect(fs.statSync(path.join(userDir(), 'linux-wallpaperengine-gnome-helper')).mode & 0o111).not.toBe(0)
    expect(m.exec.mock.calls.some((c) => c[1][0] === 'enable')).toBe(true)
    expect(result.message).toBe('gnome.active')
  })

  it('asks for a new login when the shell does not know it yet', async () => {
    writeExtension(bundledDir(), '2')
    m.infoState = ''
    const result = await svc.installGnomeExtension()
    expect(result.message).toBe('gnome.installedRelogin')
  })

  it('adds the extension to the enabled list itself when enabling fails', async () => {
    writeExtension(bundledDir(), '2')
    m.enableFails = true
    m.enabledList = "['other@x']"
    await svc.installGnomeExtension()
    const set = m.exec.mock.calls.find((c) => c[1][0] === 'set')!
    expect(set[1][3]).toBe(`['other@x', '${UUID}']`)
  })

  it('does not touch the list when it already holds the extension, or cannot be read', async () => {
    writeExtension(bundledDir(), '2')
    m.enableFails = true
    m.enabledList = `['${UUID}']`
    await svc.installGnomeExtension()
    expect(m.exec.mock.calls.some((c) => c[1][0] === 'set')).toBe(false)
    m.exec.mockImplementation(async (_f, args) => {
      if (args[0] === 'get' || args[0] === 'enable') throw new Error('x')
      return { stdout: '', stderr: '' }
    })
    await expect(svc.installGnomeExtension()).resolves.toMatchObject({ ok: true })
  })

  it('replaces an older install', async () => {
    writeExtension(bundledDir(), '3')
    writeExtension(userDir(), '2')
    fs.writeFileSync(path.join(userDir(), 'stale'), '')
    await expect(svc.installGnomeExtension()).resolves.toMatchObject({ message: 'gnome.installedRelogin', status: { state: 'needs-relogin' } })
    expect(fs.existsSync(path.join(userDir(), 'stale'))).toBe(false)
    expect(JSON.parse(fs.readFileSync(path.join(userDir(), 'metadata.json'), 'utf8'))['version-name']).toBe('3')
  })
})
