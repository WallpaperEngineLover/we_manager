import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  version: '1.0.0',
  appImage: null as string | null,
  packaged: true,
  pkg: null as { manager: string } | null,
  installedVersion: null as string | null,
  commands: new Set<string>(['apt-get', 'pkexec']),
  exec: vi.fn<(file: string, args: string[], opts: unknown) => Promise<unknown>>(),
  download: vi.fn<(url: string, dest: string, size: number, cb: (f: number) => void) => Promise<void>>(),
  verify: vi.fn<(file: string, asset: unknown) => Promise<void>>(() => Promise.resolve()),
  latest: null as unknown,
  byTag: null as unknown,
  relaunch: vi.fn<(args: string[]) => void>(),
  sent: [] as unknown[]
}))

vi.mock('electron', () => ({ app: { getVersion: () => m.version, get isPackaged() { return m.packaged } } }))
vi.mock('./config.service', () => ({
  getUpdateChecks: () => ({ app: true, engine: false }),
  setUpdateChecks: () => undefined,
  getDismissedUpdates: () => ({}),
  setDismissedUpdates: () => undefined
}))
vi.mock('./lwe-binary', () => ({ getLweStatus: () => ({ installed: false }) }))
vi.mock('../utils/flatpak', () => ({ isFlatpak: () => false }))
vi.mock('../utils/packages', () => ({ owningPackage: () => m.pkg, packageVersion: () => m.installedVersion }))
vi.mock('../utils/platform', () => ({ isCommandAvailable: (c: string) => m.commands.has(c), runningAppImage: () => m.appImage }))
vi.mock('../utils/relaunch', () => ({ relaunchApp: m.relaunch }))
vi.mock('../utils/exec', () => ({ execFileAsync: (...a: Parameters<typeof m.exec>) => m.exec(...a) }))
vi.mock('../utils/github', () => ({
  download: (...a: Parameters<typeof m.download>) => m.download(...a),
  verifyAsset: (...a: Parameters<typeof m.verify>) => m.verify(...a),
  fetchLatestRelease: () => Promise.resolve(m.latest),
  fetchReleaseByTag: () => Promise.resolve(m.byTag),
  fetchReleases: () => Promise.resolve([]),
  isVersionTag: (t: string) => /^v\d/.test(t)
}))

let svc: typeof import('./update.service')

const win = { isDestroyed: () => false, webContents: { send: (_c: string, s: unknown) => m.sent.push(s) } } as never
const asset = (name: string) => ({ name, browser_download_url: `https://x/${name}`, size: 100 })
const release = (tag: string, ...names: string[]) => ({ tag_name: tag, html_url: 'u', body: '', published_at: '2026-01-01T00:00:00Z', assets: names.map(asset) })

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  m.version = '1.0.0'
  m.appImage = null
  m.packaged = true
  m.pkg = null
  m.installedVersion = null
  m.commands = new Set(['apt-get', 'pkexec'])
  m.latest = release('v2.0.0', 'we.AppImage', 'we_amd64.deb')
  m.byTag = null
  m.sent = []
  m.exec.mockResolvedValue({})
  m.download.mockImplementation(async (_u, dest, _s, cb) => { fs.writeFileSync(dest, 'data'); cb(0.5) })
  svc = await import('./update.service')
  const { setMainWindow } = await import('../utils/notifyWindow')
  setMainWindow(win)
  svc.initUpdates()
})

const progress = () => (svc.getUpdateStatus() as { appProgress?: { stage: string; message?: string; version?: string } }).appProgress

describe('installing an update for an AppImage', () => {
  let target: string
  beforeEach(async () => {
    target = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ai-')), 'we.AppImage')
    fs.writeFileSync(target, 'old')
    m.appImage = target
    await svc.checkNow()
  })

  it('replaces the AppImage with the downloaded one, runnable, and says it is ready', async () => {
    await svc.installAppUpdate()
    expect(fs.readFileSync(target, 'utf8')).toBe('data')
    expect(fs.statSync(target).mode & 0o111).not.toBe(0)
    expect(progress()).toMatchObject({ stage: 'ready', version: 'v2.0.0' })
    expect(fs.existsSync(`${target}.download`)).toBe(false)
    expect(m.verify).toHaveBeenCalled()
  })

  it('keeps the old file and reports the error when the download is not what was published', async () => {
    m.verify.mockRejectedValueOnce(new Error('checksum mismatch'))
    await svc.installAppUpdate()
    expect(fs.readFileSync(target, 'utf8')).toBe('old')
    expect(progress()).toMatchObject({ stage: 'error', message: 'checksum mismatch' })
    expect(fs.existsSync(`${target}.download`)).toBe(false)
  })

  it('reports a release without an AppImage', async () => {
    m.latest = release('v2.0.0', 'we_amd64.deb')
    await svc.checkNow()
    await svc.installAppUpdate()
    expect(progress()?.message).toContain('no AppImage')
  })

  it('installs a chosen version, newer or older', async () => {
    m.byTag = release('v0.5.0', 'we.AppImage')
    await svc.installAppUpdate('v0.5.0')
    expect(progress()).toMatchObject({ stage: 'ready', version: 'v0.5.0' })
  })

  it('rejects something that is not a version tag and a tag without a release', async () => {
    await svc.installAppUpdate('rm -rf')
    expect(progress()).toMatchObject({ stage: 'error' })
    m.byTag = null
    await svc.installAppUpdate('v9.9.9')
    expect(progress()?.message).toContain('no v9.9.9 release')
  })

  it('does nothing without a pending update', async () => {
    m.latest = release('v1.0.0', 'we.AppImage')
    await svc.checkNow()
    await svc.installAppUpdate()
    expect(m.download).not.toHaveBeenCalled()
  })

  it('does not start a second install while one is running', async () => {
    let finish!: () => void
    m.download.mockImplementationOnce((_u, dest) => new Promise((r) => { finish = () => { fs.writeFileSync(dest, 'x'); r() } }))
    const first = svc.installAppUpdate()
    await vi.waitFor(() => { expect(progress()?.stage).toBe('downloading') })
    await svc.installAppUpdate()
    expect(m.download).toHaveBeenCalledTimes(1)
    finish()
    await first
  })
})

describe('installing a .deb', () => {
  beforeEach(async () => {
    m.pkg = { manager: 'dpkg' }
    await svc.checkNow()
  })

  it('installs through apt-get with an elevated command and cleans the download up', async () => {
    await svc.installAppUpdate()
    const call = m.exec.mock.calls[0]
    expect(call[0]).toBe('pkexec')
    expect(call[1].slice(0, 3)).toEqual(['apt-get', 'install', '-y'])
    expect(call[1].at(-1)).toMatch(/we_amd64\.deb$/)
    expect(call[1]).not.toContain('--allow-downgrades')
    expect(call[2]).toMatchObject({ timeout: 60 * 60_000 })
    expect(progress()?.stage).toBe('ready')
    expect(fs.existsSync(call[1].at(-1) as string)).toBe(false)
  })

  it('allows a downgrade only when the chosen version is older than what is installed', async () => {
    m.byTag = release('v0.5.0', 'we_amd64.deb')
    m.installedVersion = '1.0.0'
    await svc.installAppUpdate('v0.5.0')
    expect(m.exec.mock.calls[0][1]).toContain('--allow-downgrades')
  })

  it('falls back to dpkg and sudo when apt and polkit are missing', async () => {
    m.commands = new Set()
    await svc.installAppUpdate()
    expect(m.exec.mock.calls[0][0]).toBe('sudo')
    expect(m.exec.mock.calls[0][1].slice(0, 2)).toEqual(['dpkg', '-i'])
  })

  it('says the installation was not authorized when the password dialog was dismissed', async () => {
    m.exec.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 126 }))
    await svc.installAppUpdate()
    expect(progress()?.message).toBe('The installation was not authorized.')
    m.exec.mockRejectedValueOnce(Object.assign(new Error('apt failed'), { code: 100 }))
    await svc.installAppUpdate()
    expect(progress()?.message).toBe('apt failed')
  })

  it('reports a release without a .deb', async () => {
    m.latest = release('v2.0.0', 'we.AppImage')
    await svc.checkNow()
    await svc.installAppUpdate()
    expect(progress()?.message).toContain('no .deb')
  })
})

describe('other kinds of install', () => {
  it('leaves the update to the package manager', async () => {
    m.pkg = { manager: 'rpm' }
    await svc.checkNow()
    await svc.installAppUpdate()
    expect(progress()?.message).toContain('rpm install updates outside')
  })

  it('restarts the app', () => {
    const argv = process.argv
    process.argv = ['we-manager', '--no-sandbox', '--minimized', '--publish', '/a']
    svc.restartApp()
    process.argv = argv
    expect(m.relaunch).toHaveBeenCalledWith(['--no-sandbox'])
  })
})
