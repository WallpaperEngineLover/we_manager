import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  osRelease: 'ID=ubuntu\nVERSION_ID="26.04"\n',
  glibc: '2.39' as string | undefined,
  flatpak: false,
  ostree: false,
  commands: new Set<string>(),
  installDir: '',
  installed: null as null | { tag: string; asset: string },
  engine: undefined as string | undefined,
  release: null as unknown,
  exec: vi.fn<(file: string, args: string[], opts?: unknown) => Promise<{ stdout: string }>>(),
  download: vi.fn<(asset: unknown, dest: string, cb: (f: number) => void) => Promise<void>>(),
  reset: vi.fn<() => void>(),
  sent: [] as Record<string, unknown>[]
}))

vi.mock('fs', async (orig) => {
  const actual = await orig<typeof import('fs')>()
  const patched = {
    ...actual,
    existsSync: (p: string) => (p === '/etc/os-release' ? true : actual.existsSync(p)),
    readFileSync: (p: string, ...rest: unknown[]) =>
      p === '/etc/os-release' ? m.osRelease : (actual.readFileSync as (...a: unknown[]) => unknown)(p, ...rest)
  }
  return { ...patched, default: patched }
})
vi.mock('../utils/platform', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/platform')>()),
  isCommandAvailable: (c: string) => m.commands.has(c)
}))
vi.mock('../utils/paths', () => ({ getLwePrebuiltDir: () => m.installDir }))
vi.mock('../utils/flatpak', () => ({ isFlatpak: () => m.flatpak }))
vi.mock('../utils/github', () => ({
  downloadVerified: (...args: Parameters<typeof m.download>) => m.download(...args),
  fetchLatestRelease: () => Promise.resolve(m.release),
  fetchReleaseByTag: () => Promise.resolve(m.release),
  isVersionTag: (t: string) => /^v\d/.test(t)
}))
vi.mock('./lwe-install', () => ({ buildCleanBuildEnv: () => ({}) }))
vi.mock('./lwe-binary', () => ({ findLweBinary: () => m.engine, readPrebuiltRelease: () => m.installed }))
vi.mock('./lwe-features', () => ({ resetLweDetection: m.reset }))
vi.mock('./lwe-deps', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./lwe-deps')>()),
  isOstreeSystem: () => m.ostree,
  needsSyncDatabase: () => false
}))
vi.mock('../utils/exec', () => ({ execFileAsync: (...a: Parameters<typeof m.exec>) => m.exec(...a) }))
vi.mock('../i18n', () => ({ t: (k: string, p?: Record<string, unknown>) => (p ? `${k} ${JSON.stringify(p)}` : k) }))

const svc = await import('./lwe-prebuilt.service')

const envBefore = { ...process.env }
const archDesc = Object.getOwnPropertyDescriptor(process, 'arch')!
const reportDesc = Object.getOwnPropertyDescriptor(process, 'report')

function setGlibc(version: string | undefined) {
  Object.defineProperty(process, 'report', { value: { getReport: () => ({ header: { glibcVersionRuntime: version } }) }, configurable: true })
}

const win = { isDestroyed: () => false, webContents: { send: (_c: string, p: Record<string, unknown>) => m.sent.push(p) } } as never

beforeEach(() => {
  vi.clearAllMocks()
  process.env = { ...envBefore, XDG_CURRENT_DESKTOP: 'GNOME' }
  Object.defineProperty(process, 'arch', { value: 'x64', configurable: true })
  m.osRelease = 'ID=ubuntu\nVERSION_ID="26.04"\n'
  m.flatpak = false
  m.ostree = false
  m.commands = new Set(['pkexec'])
  m.installed = null
  m.engine = undefined
  m.sent = []
  m.installDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pb-')), 'lwe')
  m.exec.mockResolvedValue({ stdout: '' })
  setGlibc('2.39')
})

describe('getPrebuiltTarget', () => {
  it('is managed by the Flatpak', () => {
    m.flatpak = true
    expect(svc.getPrebuiltTarget()).toMatchObject({ supported: false, managed: true })
  })

  it('needs x86_64', () => {
    Object.defineProperty(process, 'arch', { value: 'arm64', configurable: true })
    expect(svc.getPrebuiltTarget()).toMatchObject({ supported: false, reason: 'lwe.prebuiltX64Only' })
  })

  it('picks the Ubuntu build, with the KDE variant on Plasma', () => {
    expect(svc.getPrebuiltTarget()).toMatchObject({ supported: true, asset: 'linux-wallpaperengine-generic-ubuntu-26.04-x86_64.tar.gz' })
    process.env.XDG_CURRENT_DESKTOP = 'KDE'
    expect(svc.getPrebuiltTarget().asset).toBe('linux-wallpaperengine-kde-ubuntu-26.04-x86_64.tar.gz')
  })

  it('knows Ubuntu derivatives on resolute and Fedora 44', () => {
    m.osRelease = 'ID=linuxmint\nUBUNTU_CODENAME=resolute\n'
    expect(svc.getPrebuiltTarget().asset).toContain('ubuntu-26.04')
    m.osRelease = 'ID=nobara\nID_LIKE="rhel fedora"\nVERSION_ID=44\n'
    expect(svc.getPrebuiltTarget().asset).toContain('fedora-44')
  })

  it('gives Ubuntu 24.04 and its derivatives the portable build', () => {
    m.osRelease = 'ID=ubuntu\nVERSION_ID="24.04"\nUBUNTU_CODENAME=noble\n'
    expect(svc.getPrebuiltTarget().asset).toContain('portable')
    m.osRelease = 'ID=linuxmint\nUBUNTU_CODENAME=noble\n'
    expect(svc.getPrebuiltTarget().asset).toContain('portable')
  })

  it('falls back to the portable build on a new enough glibc, and explains otherwise', () => {
    m.osRelease = 'ID=arch\n'
    expect(svc.getPrebuiltTarget().asset).toContain('portable')
    m.ostree = true
    m.osRelease = 'ID=fedora\nVERSION_ID=44\n'
    expect(svc.getPrebuiltTarget().asset).toContain('portable')
    setGlibc('2.31')
    expect(svc.getPrebuiltTarget()).toMatchObject({ supported: false, reason: expect.stringContaining('lwe.prebuiltGlibcHave') })
    setGlibc(undefined)
    expect(svc.getPrebuiltTarget().reason).toContain('lwe.prebuiltGlibc')
  })
})

describe('withSameVersionPackages', () => {
  it('installs libxkbcommon again with libxkbcommon-x11 so both end at one version', () => {
    const { withSameVersionPackages } = svc
    expect(withSameVersionPackages(['libxkbcommon-x11'])).toEqual(['libxkbcommon-x11', 'libxkbcommon'])
    expect(withSameVersionPackages(['libxkbcommon-x11', 'libxkbcommon'])).toEqual(['libxkbcommon-x11', 'libxkbcommon'])
    expect(withSameVersionPackages(['nss', 'libdrm'])).toEqual(['nss', 'libdrm'])
    expect(withSameVersionPackages([])).toEqual([])
  })
})

describe('hasPrebuiltAsset', () => {
  const release = (...names: string[]) => ({ tag_name: 'v1', assets: names.map((name) => ({ name })) }) as never

  it('accepts the system build or the portable fallback', () => {
    expect(svc.hasPrebuiltAsset(release('linux-wallpaperengine-generic-ubuntu-26.04-x86_64.tar.gz'))).toBe(true)
    expect(svc.hasPrebuiltAsset(release('linux-wallpaperengine-generic-portable-x86_64.tar.gz'))).toBe(true)
    expect(svc.hasPrebuiltAsset(release('linux-wallpaperengine-kde-portable-x86_64.tar.gz'))).toBe(false)
  })

  it('is false on an unsupported system', () => {
    m.flatpak = true
    expect(svc.hasPrebuiltAsset(release('x'))).toBe(false)
  })
})

describe('installLwePrebuilt', () => {
  const asset = { name: 'linux-wallpaperengine-generic-ubuntu-26.04-x86_64.tar.gz', size: 5 * 1024 * 1024 }

  function arrangeRelease(tag = 'v2') {
    m.release = { tag_name: tag, assets: [asset] }
    m.exec.mockImplementation(async (file, args) => {
      if (file === 'tar') {
        const staging = args[args.indexOf('-C') + 1]
        fs.writeFileSync(path.join(staging, 'linux-wallpaperengine'), 'bin')
      }
      return { stdout: '' }
    })
    m.download.mockImplementation(async (_a, _d, cb) => { cb(0.5) })
  }

  const last = () => m.sent.at(-1)!

  it('downloads, unpacks, checks the libraries and reports done', async () => {
    arrangeRelease()
    await svc.installLwePrebuilt(win)
    expect(last().stage).toBe('done')
    expect(fs.existsSync(path.join(m.installDir, 'linux-wallpaperengine'))).toBe(true)
    expect(JSON.parse(fs.readFileSync(path.join(m.installDir, '.release'), 'utf8'))).toEqual({ tag: 'v2', asset: asset.name })
    expect(m.reset).toHaveBeenCalled()
    expect(m.sent.some((s) => s.percentage === 40)).toBe(true)
  })

  it('does not download again when that release is installed', async () => {
    arrangeRelease()
    fs.mkdirSync(m.installDir, { recursive: true })
    fs.writeFileSync(path.join(m.installDir, 'linux-wallpaperengine'), 'bin')
    m.installed = { tag: 'v2', asset: asset.name }
    await svc.installLwePrebuilt(win)
    expect(m.download).not.toHaveBeenCalled()
    expect(last().message).toContain('lwe.upToDate')
  })

  it('reports an unknown tag, a missing release and a missing asset', async () => {
    arrangeRelease()
    await svc.installLwePrebuilt(win, 'nonsense')
    expect(last()).toMatchObject({ stage: 'error' })
    m.release = null
    await svc.installLwePrebuilt(win, 'v9')
    expect(String(last().message)).toContain('lwe.installFailed')
    m.release = { tag_name: 'v3', assets: [] }
    await svc.installLwePrebuilt(win)
    expect(last().stage).toBe('error')
  })

  it('cleans up after a failed download', async () => {
    arrangeRelease()
    m.download.mockRejectedValue(new Error('checksum'))
    await svc.installLwePrebuilt(win)
    expect(last()).toMatchObject({ stage: 'error', percentage: 0 })
    expect(fs.existsSync(`${m.installDir}.new`)).toBe(false)
  })

  it('installs missing libraries with apt on Ubuntu and checks again', async () => {
    arrangeRelease()
    let checks = 0
    m.exec.mockImplementation(async (file, args) => {
      if (file === 'tar') fs.writeFileSync(path.join(args[args.indexOf('-C') + 1], 'linux-wallpaperengine'), 'bin')
      if (file === 'ldd') return { stdout: ++checks === 1 ? '\tlibfoo.so.1 => not found\n' : '\tlibc.so.6 => /lib/libc.so.6\n' }
      if (file === 'apt-cache') return { stdout: '' }
      if (file === 'dpkg-query') throw new Error('not installed')
      return { stdout: '' }
    })
    await svc.installLwePrebuilt(win)
    expect(m.exec.mock.calls.find((c) => c[0] === 'pkexec' && c[1][0] === 'apt-get')?.[2]).toMatchObject({ timeout: 60 * 60_000 })
    expect(last().stage).toBe('done')
  })

  it('asks for a reboot after layering libraries on an immutable system', async () => {
    arrangeRelease()
    m.ostree = true
    m.osRelease = 'ID=fedora\nVERSION_ID=44\n'
    m.release = { tag_name: 'v2', assets: [{ ...asset, name: 'linux-wallpaperengine-generic-portable-x86_64.tar.gz' }] }
    m.exec.mockImplementation(async (file, args) => {
      if (file === 'tar') fs.writeFileSync(path.join(args[args.indexOf('-C') + 1], 'linux-wallpaperengine'), 'bin')
      return { stdout: file === 'ldd' || args.includes('--check-libraries') ? 'libx.so => not found\n' : '' }
    })
    await svc.installLwePrebuilt(win)
    expect(m.exec.mock.calls.find((c) => c[0] === 'rpm-ostree')?.[2]).toMatchObject({ timeout: 60 * 60_000 })
    expect(String(last().message)).toContain('lwe.installedRebootNeeded')
  })

  it('fails when the libraries are still missing after installing', async () => {
    arrangeRelease()
    m.osRelease = 'ID=fedora\nVERSION_ID=43\n'
    m.commands = new Set(['pkexec', 'dnf'])
    m.release = { tag_name: 'v2', assets: [{ ...asset, name: 'linux-wallpaperengine-generic-portable-x86_64.tar.gz' }] }
    m.exec.mockImplementation(async (file, args) => {
      if (file === 'tar') fs.writeFileSync(path.join(args[args.indexOf('-C') + 1], 'linux-wallpaperengine'), 'bin')
      return { stdout: file === 'ldd' || args.includes('--check-libraries') ? 'libx.so => not found\n' : '' }
    })
    await svc.installLwePrebuilt(win)
    expect(m.exec.mock.calls.some((c) => c[0] === 'pkexec' && c[1][0] === 'dnf')).toBe(true)
    expect(last().stage).toBe('error')
  })

  it.each([
    ['the release that was there', true],
    ['an engine from somewhere else', false]
  ])('leaves %s in charge when the new one lacks libraries', async (_what, prebuilt) => {
    arrangeRelease()
    m.engine = prebuilt ? path.join(m.installDir, 'linux-wallpaperengine') : '/usr/local/bin/linux-wallpaperengine'
    if (prebuilt) {
      fs.mkdirSync(m.installDir, { recursive: true })
      fs.writeFileSync(m.engine, 'old')
    }
    m.exec.mockImplementation(async (file, args) => {
      if (file === 'tar') fs.writeFileSync(path.join(args[args.indexOf('-C') + 1], 'linux-wallpaperengine'), 'new')
      if (file === 'pkexec') throw new Error('dismissed')
      return { stdout: file === 'ldd' ? 'libx.so => not found\n' : '' }
    })
    await svc.installLwePrebuilt(win)
    expect(last().stage).toBe('error')
    const left = fs.existsSync(m.installDir) ? fs.readFileSync(path.join(m.installDir, 'linux-wallpaperengine'), 'utf8') : null
    expect(left).toBe(prebuilt ? 'old' : null)
    expect(fs.existsSync(`${m.installDir}.old`)).toBe(false)
  })

  it('tells the user to install by hand on an unknown distribution', async () => {
    arrangeRelease()
    m.osRelease = 'ID=gentoo\n'
    m.release = { tag_name: 'v2', assets: [{ ...asset, name: 'linux-wallpaperengine-generic-portable-x86_64.tar.gz' }] }
    m.exec.mockImplementation(async (file, args) => {
      if (file === 'tar') fs.writeFileSync(path.join(args[args.indexOf('-C') + 1], 'linux-wallpaperengine'), 'bin')
      return { stdout: file === 'ldd' || args.includes('--check-libraries') ? 'libx.so => not found\n' : '' }
    })
    await svc.installLwePrebuilt(win)
    expect(String(last().message)).toContain('libx.so')
    expect(JSON.parse(fs.readFileSync(path.join(m.installDir, '.release'), 'utf8'))).toMatchObject({ tag: 'v2', incomplete: true })
  })
})

process.on('exit', () => {
  Object.defineProperty(process, 'arch', archDesc)
  if (reportDesc) Object.defineProperty(process, 'report', reportDesc)
})
