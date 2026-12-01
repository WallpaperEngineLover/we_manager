import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ home: '', packaged: true, exe: '/opt/we/we-manager', flatpak: false, desktop: 'kde' }))

vi.mock('os', async (orig) => {
  const actual = await orig<typeof import('os')>()
  return { ...actual, homedir: () => m.home }
})
vi.mock('electron', () => ({ app: { get isPackaged() { return m.packaged }, getPath: () => m.exe } }))
vi.mock('../utils/platform', () => ({ detectDesktopEnv: () => m.desktop }))
vi.mock('../utils/flatpak', () => ({ isFlatpak: () => m.flatpak }))

const svc = await import('./autostart.service')

const envBefore = { ...process.env }
const entry = () => path.join(m.home, '.config', 'autostart', 'we-manager.desktop')
const execLine = () => /^Exec=(.*)$/m.exec(fs.readFileSync(entry(), 'utf8'))![1]

beforeEach(() => {
  m.home = fs.mkdtempSync(path.join(os.tmpdir(), 'as-'))
  m.packaged = true
  m.exe = path.join(m.home, 'app', 'we-manager')
  m.flatpak = false
  process.env = { ...envBefore }
  delete process.env.APPIMAGE
  delete process.env.FLATPAK_ID
  fs.mkdirSync(path.dirname(m.exe), { recursive: true })
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => { process.env = { ...envBefore } })

describe('autostart', () => {
  it('is supported only for a packaged app', () => {
    expect(svc.isAutostartSupported()).toBe(true)
    m.packaged = false
    expect(svc.isAutostartSupported()).toBe(false)
    svc.setAutostartEnabled(true, false)
    expect(fs.existsSync(entry())).toBe(false)
  })

  it('writes a desktop entry and removes it again', () => {
    svc.setAutostartEnabled(true, false)
    const text = fs.readFileSync(entry(), 'utf8')
    expect(text).toContain('[Desktop Entry]')
    expect(text).toContain('Type=Application')
    svc.setAutostartEnabled(false, false)
    expect(fs.existsSync(entry())).toBe(false)
    expect(() => svc.setAutostartEnabled(false, false)).not.toThrow()
  })

  it('adds --minimized when asked', () => {
    svc.setAutostartEnabled(true, true)
    expect(execLine()).toMatch(/--minimized$/)
  })

  it('starts the .deb with --no-sandbox unless its chrome-sandbox is setuid root', () => {
    svc.setAutostartEnabled(true, false)
    expect(execLine()).toContain('--no-sandbox')
  })

  it('does not add --no-sandbox for an AppImage and starts the AppImage itself', () => {
    process.env.APPIMAGE = '/home/me/WE Manager.AppImage'
    svc.setAutostartEnabled(true, false)
    expect(execLine()).toBe('"/home/me/WE Manager.AppImage"')
  })

  it('runs flatpak run inside a Flatpak', () => {
    m.flatpak = true
    process.env.FLATPAK_ID = 'org.x.App'
    svc.setAutostartEnabled(true, false)
    expect(execLine()).toBe('flatpak run org.x.App')
  })

  it('escapes percent signs and quotes in the command', () => {
    process.env.APPIMAGE = '/opt/50%/we "x".AppImage'
    svc.setAutostartEnabled(true, false)
    expect(execLine()).toBe('"/opt/50%%/we \\"x\\".AppImage"')
  })

  it('gives the compositor line only for a packaged app', () => {
    expect(svc.getCompositorAutostartLine()).not.toBeUndefined()
    m.packaged = false
    expect(svc.getCompositorAutostartLine()).toBeNull()
  })

  it('rewrites an entry when the app moved, and leaves a current one alone', () => {
    svc.setAutostartEnabled(true, false)
    const before = fs.statSync(entry()).mtimeMs
    svc.refreshAutostartExec(false)
    expect(fs.statSync(entry()).mtimeMs).toBe(before)
    process.env.APPIMAGE = '/moved/we.AppImage'
    svc.refreshAutostartExec(false)
    expect(execLine()).toBe('/moved/we.AppImage')
  })

  it('does nothing without an entry, and is quiet about a missing one', () => {
    expect(() => svc.refreshAutostartExec(false)).not.toThrow()
    expect(fs.existsSync(entry())).toBe(false)
  })
})
