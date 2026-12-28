import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ home: '', packaged: true, exe: '/opt/we/we-manager', flatpak: false, desktop: 'kde', appImage: undefined as string | undefined, noSandbox: false, unshare: 1 }))

vi.mock('os', async (orig) => {
  const actual = await orig<typeof import('os')>()
  return { ...actual, homedir: () => m.home }
})
vi.mock('electron', () => ({ app: { get isPackaged() { return m.packaged }, getPath: () => m.exe, commandLine: { hasSwitch: () => m.noSandbox } } }))
vi.mock('child_process', async (orig) => ({ ...(await orig<typeof import('child_process')>()), spawnSync: () => ({ status: m.unshare }) }))
vi.mock('../utils/platform', () => ({ detectDesktopEnv: () => m.desktop, runningAppImage: () => m.appImage }))
vi.mock('../utils/flatpak', () => ({ isFlatpak: () => m.flatpak }))

let svc: typeof import('./autostart.service')

const envBefore = { ...process.env }
const entry = () => path.join(m.home, '.config', 'autostart', 'we-manager.desktop')
const execLine = () => /^Exec=(.*)$/m.exec(fs.readFileSync(entry(), 'utf8'))![1]

beforeEach(async () => {
  vi.resetModules()
  m.noSandbox = false
  m.unshare = 1
  m.home = fs.mkdtempSync(path.join(os.tmpdir(), 'as-'))
  m.packaged = true
  m.exe = path.join(m.home, 'app', 'we-manager')
  m.flatpak = false
  m.appImage = undefined
  process.env = { ...envBefore }
  delete process.env.APPIMAGE
  delete process.env.FLATPAK_ID
  delete process.env.XDG_CONFIG_HOME
  svc = await import('./autostart.service')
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

  it('leaves the sandbox on when the running app has it', () => {
    svc.setAutostartEnabled(true, false)
    expect(execLine()).toBe(m.exe)
  })

  it('passes --no-sandbox on when the app only runs with it', () => {
    m.noSandbox = true
    svc.setAutostartEnabled(true, false)
    expect(execLine()).toBe(`${m.exe} --no-sandbox`)
  })

  it('takes a needless --no-sandbox out of the entry an older version wrote', () => {
    m.noSandbox = true
    m.unshare = 0
    fs.mkdirSync(path.dirname(entry()), { recursive: true })
    fs.writeFileSync(entry(), `[Desktop Entry]\nExec=${m.exe} --no-sandbox\n`)
    svc.refreshAutostartExec(false)
    expect(execLine()).toBe(m.exe)
  })

  it('follows XDG_CONFIG_HOME, but not the one of a Flatpak', () => {
    process.env.XDG_CONFIG_HOME = path.join(m.home, 'conf')
    svc.setAutostartEnabled(true, false)
    expect(fs.existsSync(path.join(m.home, 'conf', 'autostart', 'we-manager.desktop'))).toBe(true)
    expect(fs.existsSync(entry())).toBe(false)
    m.flatpak = true
    svc.setAutostartEnabled(true, false)
    expect(fs.existsSync(entry())).toBe(true)
  })

  it('does not add --no-sandbox for an AppImage and starts the AppImage itself', () => {
    m.appImage = '/home/me/WE Manager.AppImage'
    m.noSandbox = true
    svc.setAutostartEnabled(true, false)
    expect(execLine()).toBe('"/home/me/WE Manager.AppImage"')
  })

  it('ignores the AppImage of the program that started the app', () => {
    process.env.APPIMAGE = '/apps/terminal.AppImage'
    svc.setAutostartEnabled(true, false)
    expect(execLine()).toBe(m.exe)
  })

  it('runs flatpak run inside a Flatpak', () => {
    m.flatpak = true
    process.env.FLATPAK_ID = 'org.x.App'
    svc.setAutostartEnabled(true, false)
    expect(execLine()).toBe('flatpak run org.x.App')
  })

  it('escapes percent signs and quotes in the command', () => {
    m.appImage = '/opt/50%/we "x".AppImage'
    svc.setAutostartEnabled(true, false)
    expect(execLine()).toBe('"/opt/50%%/we \\\\"x\\\\".AppImage"')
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
    m.appImage = '/moved/we.AppImage'
    svc.refreshAutostartExec(false)
    expect(execLine()).toBe('/moved/we.AppImage')
  })

  it('does nothing without an entry, and is quiet about a missing one', () => {
    expect(() => svc.refreshAutostartExec(false)).not.toThrow()
    expect(fs.existsSync(entry())).toBe(false)
  })
})
