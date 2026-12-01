import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  flatpak: false,
  ostree: false,
  osRelease: 'ID=debian\n' as string | null,
  commands: new Set<string>(['pkexec']),
  execSync: vi.fn<(file: string, args: string[]) => string>(),
  exec: vi.fn<(file: string, args: string[], opts: unknown) => Promise<unknown>>(() => Promise.resolve({})),
  sync: [] as string[],
  libnode: false,
  lib64: [] as string[],
  pacmanConf: '[options]\n[core]\n[extra]\n',
  sent: [] as Record<string, unknown>[]
}))

vi.mock('child_process', () => ({ execFileSync: (f: string, a: string[]) => m.execSync(f, a) }))
vi.mock('fs', async (orig) => {
  const actual = await orig<typeof import('fs')>()
  const patched = {
    ...actual,
    readFileSync: (p: string, ...rest: unknown[]) => {
      if (p === '/etc/os-release') { if (m.osRelease === null) throw new Error('ENOENT'); return m.osRelease }
      if (p === '/etc/pacman.conf') return m.pacmanConf
      return (actual.readFileSync as (...a: unknown[]) => unknown)(p, ...rest)
    },
    existsSync: (p: string) => (p === '/run/ostree-booted' ? m.ostree : p === '/usr/lib/libnode.so' ? m.libnode : actual.existsSync(p)),
    readdirSync: (p: string, ...rest: unknown[]) => {
      if (p === '/var/lib/pacman/sync') return m.sync
      if (p === '/usr/lib64') return m.lib64
      return (actual.readdirSync as (...a: unknown[]) => unknown)(p, ...rest)
    }
  }
  return { ...patched, default: patched }
})
vi.mock('../utils/platform', () => ({ isCommandAvailable: (c: string) => m.commands.has(c) }))
vi.mock('../utils/flatpak', () => ({ isFlatpak: () => m.flatpak }))
vi.mock('../utils/exec', () => ({ execFileAsync: (...a: Parameters<typeof m.exec>) => m.exec(...a) }))
vi.mock('../i18n', () => ({ t: (k: string) => k }))

const deps = await import('./lwe-deps')

const win = { isDestroyed: () => false, webContents: { send: (_c: string, p: Record<string, unknown>) => m.sent.push(p) } } as never

beforeEach(() => {
  vi.clearAllMocks()
  m.flatpak = false
  m.ostree = false
  m.osRelease = 'ID=debian\n'
  m.commands = new Set(['pkexec'])
  m.sent = []
  m.sync = ['core.db', 'extra.db']
  m.libnode = true
  m.lib64 = ['libnode.so.109']
  m.execSync.mockImplementation((file, args) => {
    if (file === 'pacman-conf') return 'core\nextra\n'
    if (file === 'rpm' && args[0] === '-qa') return 'nodejs20-libs\n'
    return ''
  })
  m.exec.mockResolvedValue({})
})

describe('distribution detection', () => {
  it('reads the ids of os-release', () => {
    expect(deps.parseOsReleaseIds('NAME="x"\nID=nobara\nID_LIKE="rhel fedora"\n')).toEqual(['nobara', 'rhel', 'fedora'])
    expect(deps.parseOsReleaseIds("ID='Arch'\n")).toEqual(['arch'])
  })

  it('keeps the fields and takes the family from ID and ID_LIKE', () => {
    const release = deps.parseOsRelease('NAME="Nobara Linux"\nID=nobara\nID_LIKE="rhel fedora"\nVERSION_ID=44\n')
    expect(release).toEqual({
      fields: { NAME: 'Nobara Linux', ID: 'nobara', ID_LIKE: 'rhel fedora', VERSION_ID: '44' },
      ids: ['nobara', 'rhel', 'fedora'],
      distro: 'fedora'
    })
    expect(deps.parseOsRelease('')).toEqual({ fields: {}, ids: [], distro: 'unknown' })
  })

  it.each([
    [['nobara', 'fedora'], 'fedora'],
    [['endeavouros', 'arch'], 'arch'],
    [['pop', 'ubuntu', 'debian'], 'debian'],
    [['opensuse-tumbleweed'], 'suse'],
    [['gentoo'], 'unknown'],
    [[], 'unknown']
  ])('maps %j to %s', (ids, expected) => {
    expect(deps.distroFromIds(ids)).toBe(expected)
  })

  it('detects the distribution from the file and survives a missing one', () => {
    m.osRelease = 'ID=fedora\n'
    expect(deps.detectDistro()).toBe('fedora')
    m.osRelease = null
    expect(deps.detectDistro()).toBe('unknown')
  })

  it('knows image based systems', () => {
    m.ostree = true
    expect(deps.isOstreeSystem()).toBe(true)
  })
})

describe('helpers', () => {
  it('keeps an installed nodejs devel package, else follows the libs', () => {
    expect(deps.nodeDevelPackage(['nodejs20-devel'])).toBeNull()
    expect(deps.nodeDevelPackage(['nodejs-devel'])).toBeNull()
    expect(deps.nodeDevelPackage(['nodejs20-libs', 'nodejs22-libs'])).toBe('nodejs22-devel')
    expect(deps.nodeDevelPackage(['nodejs-libs'])).toBe('nodejs-devel')
    expect(deps.nodeDevelPackage([])).toBe('nodejs-devel')
  })

  it('quotes paths for a shell line', () => {
    expect(deps.quotedPaths(['/a b', '/c'])).toBe('"/a b" "/c"')
  })

  it('lists the repositories of pacman.conf', () => {
    expect(deps.parsePacmanRepos('[options]\nHoldPkg = x\n[core]\n [extra] \n#[no]\n')).toEqual(['core', 'extra'])
  })

  it('checks that every repository has a database', () => {
    expect(deps.pacmanHasSyncDatabases()).toBe(true)
    m.sync = ['core.db']
    expect(deps.pacmanHasSyncDatabases()).toBe(false)
    m.execSync.mockImplementation(() => { throw new Error('no pacman-conf') })
    m.sync = ['core.db', 'extra.db']
    expect(deps.pacmanHasSyncDatabases()).toBe(true)
    m.pacmanConf = '[options]\n'
    expect(deps.pacmanHasSyncDatabases()).toBe(true)
    m.sync = ['x']
    expect(deps.pacmanHasSyncDatabases()).toBe(false)
  })
})

describe('installLweDeps', () => {
  const last = () => m.sent.at(-1)!

  it('does not install inside a Flatpak, on unknown or image based systems', async () => {
    m.flatpak = true
    await expect(deps.installLweDeps(win)).resolves.toBe(false)
    expect(last().message).toBe('lwe.flatpakManaged')
    m.flatpak = false
    m.osRelease = 'ID=gentoo\n'
    await expect(deps.installLweDeps(win)).resolves.toBe(false)
    expect(last().message).toBe('lwe.noDistroDeps')
    m.osRelease = 'ID=fedora\n'
    m.ostree = true
    await expect(deps.installLweDeps(win)).resolves.toBe(false)
    expect(last().message).toBe('lwe.imageBasedSystem')
  })

  it('installs with apt-get on Debian', async () => {
    await expect(deps.installLweDeps(win)).resolves.toBe(true)
    expect(m.exec.mock.calls[0][0]).toBe('pkexec')
    expect(m.exec.mock.calls[0][1].slice(0, 3)).toEqual(['apt-get', 'install', '-y'])
    expect(last()).toMatchObject({ stage: 'done', message: 'lwe.depsInstalled' })
  })

  it('uses sudo without pkexec', async () => {
    m.commands = new Set()
    await deps.installLweDeps(win)
    expect(m.exec.mock.calls[0][0]).toBe('sudo')
  })

  it('adds the matching nodejs devel package on Fedora', async () => {
    m.osRelease = 'ID=fedora\n'
    await deps.installLweDeps(win)
    expect(m.exec.mock.calls[0][1]).toContain('nodejs20-devel')
    expect(m.exec.mock.calls[0][1]).toContain('--skip-unavailable')
  })

  it('syncs the databases first when Arch has none, and warns about missing libnode', async () => {
    m.osRelease = 'ID=arch\n'
    m.sync = []
    m.libnode = false
    await deps.installLweDeps(win)
    expect(m.exec.mock.calls[0][1].slice(0, 2)).toEqual(['pacman', '-Sy'])
    expect(last().message).toBe('lwe.depsInstalledNoV8')
  })

  it('installs mpv-devel first on openSUSE and picks the FFmpeg that libmpv uses', async () => {
    m.osRelease = 'ID=opensuse-tumbleweed\n'
    m.lib64 = []
    m.execSync.mockImplementation((_f, args) => {
      if (args.includes('--requires')) return 'libavcodec.so.61()(64bit)\n'
      if (args.includes('--whatprovides')) return '7.1.1\n'
      return ''
    })
    await deps.installLweDeps(win)
    expect(m.exec.mock.calls[0][1]).toContain('mpv-devel')
    expect(m.exec.mock.calls[1][1]).toContain('ffmpeg-7-libavcodec-devel')
    expect(last().message).toBe('lwe.depsInstalledNoV8Suse')
  })

  it('falls back to pkgconfig names when the FFmpeg version is unknown', async () => {
    m.osRelease = 'ID=opensuse-leap\n'
    m.execSync.mockImplementation(() => { throw new Error('no rpm') })
    await deps.installLweDeps(win)
    expect(m.exec.mock.calls[1][1]).toContain('pkgconfig(libavcodec)')
  })

  it('reports a failed install, also the first openSUSE step', async () => {
    m.exec.mockRejectedValue(new Error('denied'))
    await expect(deps.installLweDeps(win)).resolves.toBe(false)
    expect(last().message).toBe('lwe.depsFailed')
    m.osRelease = 'ID=suse\n'
    await expect(deps.installLweDeps(win)).resolves.toBe(false)
    expect(m.exec).toHaveBeenCalledTimes(2)
  })
})
