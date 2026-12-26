import { spawnSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LweInstallProgress } from '@shared/types'

const h = await vi.hoisted(async () => {
  const fsMod = await import('fs')
  const osMod = await import('os')
  const pathMod = await import('path')
  const root = fsMod.mkdtempSync(pathMod.join(osMod.tmpdir(), 'wem-install-'))
  return {
    root,
    calls: [] as { file: string; args: string[]; cwd?: string }[],
    missing: new Set<string>(),
    failOn: null as ((file: string, args: string[]) => Error | null) | null,
    repoUrl: null as string | null,
    branch: null as string | null,
    cmakeArgs: null as string | null,
    installStdout: '',
    installedAt: null as string | null
  }
})

vi.mock('electron', () => ({ app: { getPath: () => '/tmp' } }))
vi.mock('../i18n', () => ({
  t: (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key)
}))
vi.mock('../utils/exec', () => ({
  execFileAsync: async (file: string, args: string[], opts?: { cwd?: string }) => {
    h.calls.push({ file, args, cwd: opts?.cwd })
    const err = h.failOn?.(file, args)
    if (err) throw err
    return { stdout: file === 'pkexec' ? h.installStdout : '', stderr: '' }
  }
}))
vi.mock('../utils/buildDir', () => ({
  lweBuildDir: () => path.join(h.root, 'build-dir'),
  isOwnDirectory: () => true
}))
vi.mock('../utils/paths', () => ({
  getWorkshopPath: () => path.join(h.root, 'workshop'),
  getLweManifestPath: () => path.join(h.root, 'manifest.json'),
  getLwePrebuiltDir: () => path.join(h.root, 'prebuilt'),
  getSteamRoots: () => []
}))
vi.mock('../utils/platform', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/platform')>()),
  isCommandAvailable: (name: string) => !h.missing.has(name)
}))
vi.mock('./config.service', () => ({
  getLweRepoUrl: () => h.repoUrl,
  getLweRepoBranch: () => h.branch,
  getLweCmakeArgs: () => h.cmakeArgs
}))

vi.mock('./lwe-binary', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./lwe-binary')>()
  return { ...actual, getLweStatus: () => (h.installedAt ? { ...actual.getLweStatus(), installed: true, path: h.installedAt, managedBy: undefined } : actual.getLweStatus()) }
})
vi.mock('./lwe-instances', async (importOriginal) => ({ ...(await importOriginal<typeof import('./lwe-instances')>()), stopLwe: async () => {} }))

const { installLwe, uninstallLwe, buildCleanBuildEnv } = await import('./lwe-install')

const buildDir = path.join(h.root, 'build-dir')
const marker = '###LWE_INSTALL_MANIFEST###'

function fakeWindow(): { win: Parameters<typeof installLwe>[0]; sent: LweInstallProgress[] } {
  const sent: LweInstallProgress[] = []
  const win = { isDestroyed: () => false, webContents: { send: (_channel: string, progress: LweInstallProgress) => sent.push(progress) } }
  return { win: win as unknown as Parameters<typeof installLwe>[0], sent }
}

function summary(): string[] {
  return h.calls.map((c) => [c.file, ...c.args.slice(0, 3)].join(' '))
}

beforeEach(() => {
  h.calls = []
  h.missing = new Set()
  h.failOn = null
  h.repoUrl = 'https://example.org/lwe.git'
  h.branch = null
  h.cmakeArgs = null
  h.installStdout = `installing...\n${marker}\n/usr/local/bin/a\n  /usr/local/lib/b  \n\n`
  fs.rmSync(buildDir, { recursive: true, force: true })
  fs.rmSync(path.join(h.root, 'manifest.json'), { force: true })
  fs.mkdirSync(path.join(h.root, 'prebuilt'), { recursive: true })
})

afterAll(() => {
  fs.rmSync(h.root, { recursive: true, force: true })
})

describe('installLwe from a repository', () => {
  it('clones, configures, compiles and installs in one elevated step', async () => {
    h.branch = 'dev'
    h.cmakeArgs = '-DFOO=1 "-DBAR=a b"'
    const { win, sent } = fakeWindow()
    await installLwe(win)

    const cores = String(Math.max(1, os.cpus().length - 1))
    expect(summary()).toEqual([
      'git clone --depth 1',
      'cmake .. -DCMAKE_BUILD_TYPE=Release -DCMAKE_INSTALL_PREFIX=/usr/local',
      `make -j ${cores}`,
      'pkexec bash -c ' + h.calls[3].args[2]
    ])
    expect(h.calls[0].args).toEqual(['clone', '--depth', '1', '--recursive', '--branch', 'dev', 'https://example.org/lwe.git', buildDir])
    expect(h.calls[1].args.slice(-2)).toEqual(['-DFOO=1', '-DBAR=a b'])
    expect(h.calls[1].cwd).toBe(path.join(buildDir, 'build'))
    const script = h.calls[3].args[2]
    expect(script).toContain('make install')
    expect(script).toContain(`rm -rf ${JSON.stringify(buildDir)}`)
    expect(script).toContain(marker)

    expect(sent.map((s) => [s.stage, s.percentage])).toEqual([
      ['cloning', 0],
      ['cloning', 5],
      ['building', 25],
      ['building', 40],
      ['building', 80],
      ['installing', 85],
      [sent.at(-1)!.stage, 100]
    ])
    expect(['done', 'error']).toContain(sent.at(-1)!.stage)
    expect(JSON.parse(fs.readFileSync(path.join(h.root, 'manifest.json'), 'utf8'))).toEqual({
      files: ['/usr/local/bin/a', '/usr/local/lib/b'],
      symlink: '/usr/local/bin/linux-wallpaperengine'
    })
    expect(fs.existsSync(path.join(h.root, 'prebuilt'))).toBe(false)
    expect(fs.statSync(buildDir).mode & 0o777).toBe(0o700)
  })

  it.each([[0, true], [2, false]])('ends the elevated step with the status of make install (%i)', async (status, installed) => {
    const { win } = fakeWindow()
    await installLwe(win)
    const script = h.calls.find((c) => c.file === 'pkexec')!.args[2]

    const bin = path.join(h.root, 'fake-bin')
    fs.mkdirSync(bin, { recursive: true })
    const log = path.join(h.root, 'tools.log')
    fs.writeFileSync(log, '')
    const tool = (name: string, code: number) => {
      fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho ${name} >> ${JSON.stringify(log)}\nexit ${code}\n`, { mode: 0o755 })
    }
    tool('make', status)
    for (const name of ['patchelf', 'ldconfig', 'ln']) tool(name, 0)
    fs.mkdirSync(path.join(buildDir, 'build'), { recursive: true })
    fs.writeFileSync(path.join(buildDir, 'build', 'install_manifest.txt'), '/usr/local/bin/a')
    const own = script.replace(/^export PATH=.*$/m, `export PATH=${JSON.stringify(`${bin}:/usr/bin:/bin`)}`)
    expect(own).toContain(bin)

    const run = spawnSync('bash', ['-c', own], { encoding: 'utf8' })
    expect(run.status).toBe(status)
    expect(run.stdout.trim()).toBe(installed ? `${marker}\n/usr/local/bin/a` : '')
    expect(fs.readFileSync(log, 'utf8').trim().split('\n')).toEqual(installed ? ['make', 'patchelf', 'ldconfig', 'ln'] : ['make'])
    expect(fs.existsSync(buildDir)).toBe(false)
  })

  it('keeps the downloaded engine when the install fails', async () => {
    h.failOn = (file) => (file === 'pkexec' ? new Error('make install failed') : null)
    const { win, sent } = fakeWindow()
    await installLwe(win)
    expect(sent.at(-1)!.stage).toBe('error')
    expect(fs.existsSync(path.join(h.root, 'prebuilt'))).toBe(true)
  })

  it('writes no manifest when the install printed none', async () => {
    h.installStdout = 'done'
    const { win } = fakeWindow()
    await installLwe(win)
    expect(fs.existsSync(path.join(h.root, 'manifest.json'))).toBe(false)
  })

  it('stops before cloning when a build tool is missing', async () => {
    h.missing = new Set(['cmake', 'make'])
    const { win, sent } = fakeWindow()
    await installLwe(win)
    expect(h.calls).toEqual([])
    expect(sent).toHaveLength(2)
    expect(sent[1]).toMatchObject({ stage: 'error', percentage: 0 })
    expect(sent[1].message).toContain('cmake, make')
  })

  it('reports compiler errors and removes the build folder of a clone', async () => {
    h.failOn = (file) => {
      if (file !== 'make') return null
      const err = new Error('Command failed') as Error & { stderr: string }
      err.stderr = ['make[2]: Entering directory x', 'src/a.cpp:10:5: error: nope', 'noise', 'src/b.cpp:3:1: fatal error: gone.h', 'ld returned 1 exit status'].join('\n')
      return err
    }
    const { win, sent } = fakeWindow()
    await installLwe(win)
    const last = sent.at(-1)!
    expect(last.stage).toBe('error')
    expect(last.percentage).toBe(0)
    expect(last.message).toContain('src/a.cpp:10:5: error: nope\nsrc/b.cpp:3:1: fatal error: gone.h\nld returned 1 exit status')
    expect(last.message).not.toContain('noise')
    expect(fs.existsSync(buildDir)).toBe(false)
  })

  it('falls back to other error lines and then to the tail of the output', async () => {
    h.failOn = (file) => (file === 'cmake' ? Object.assign(new Error('x'), { stderr: 'CMake Error at CMakeLists.txt:1\nmore\nPermission denied' }) : null)
    let fake = fakeWindow()
    await installLwe(fake.win)
    expect(fake.sent.at(-1)!.message.split('\n').slice(1)).toEqual(['CMake Error at CMakeLists.txt:1', 'Permission denied'])

    h.calls = []
    h.failOn = (file) => (file === 'cmake' ? Object.assign(new Error('x'), { stderr: 'make[1]: Entering directory y\nlast words\n\n' }) : null)
    fake = fakeWindow()
    await installLwe(fake.win)
    expect(fake.sent.at(-1)!.message.split('\n').slice(1)).toEqual(['last words'])

    h.failOn = () => new Error('plain failure')
    fake = fakeWindow()
    await installLwe(fake.win)
    expect(fake.sent.at(-1)!.message).toContain('plain failure')
  })
})

describe('installLwe from a local source folder', () => {
  const source = path.join(h.root, 'source')

  beforeEach(() => {
    fs.mkdirSync(source, { recursive: true })
    h.repoUrl = source
  })

  it('copies the tree with rsync, remembers the source and keeps the build folder when it fails', async () => {
    h.failOn = (file) => (file === 'make' ? new Error('make failed') : null)
    const { win, sent } = fakeWindow()
    await installLwe(win)
    expect(h.calls[0].file).toBe('rsync')
    expect(h.calls[0].args.slice(0, 4)).toEqual(['-a', '--no-times', '--checksum', '--delete'])
    expect(h.calls[0].args.slice(-2)).toEqual([`${source}/`, `${buildDir}/`])
    expect(fs.readFileSync(path.join(buildDir, '.lwe-source-path'), 'utf8')).toBe(source)
    expect(sent.at(-1)!.stage).toBe('error')
    expect(fs.existsSync(buildDir)).toBe(true)
  })

  it('uses tar when rsync is missing', async () => {
    h.missing = new Set(['rsync'])
    const { win } = fakeWindow()
    await installLwe(win)
    expect(h.calls[0].file).toBe('bash')
    expect(h.calls[0].args.slice(2, 5)).toEqual(['bash', source, buildDir])
    expect(h.calls[0].args.slice(5)).toContain('--exclude=./.git')
    expect(h.calls[0].args.slice(5)).toContain('--exclude=__pycache__')
  })

  it('reuses the build folder, cleans it once the cmake options change and hands it back to the user', async () => {
    const { win } = fakeWindow()
    await installLwe(win)
    const script = h.calls.find((c) => c.file === 'pkexec')!.args[2]
    expect(script).toContain(`chown -R ${process.getuid!()}:${process.getgid!()} ${JSON.stringify(buildDir)}`)
    expect(script).not.toContain('rm -rf')

    fs.writeFileSync(path.join(buildDir, 'keep-me'), 'x')
    h.calls = []
    await installLwe(fakeWindow().win)
    expect(fs.existsSync(path.join(buildDir, 'keep-me'))).toBe(true)
    expect(h.calls.some((c) => c.file === 'make' && c.args[0] === 'clean')).toBe(false)

    h.calls = []
    h.cmakeArgs = '-DOTHER=1'
    await installLwe(fakeWindow().win)
    expect(fs.existsSync(path.join(buildDir, 'keep-me'))).toBe(true)
    const order = summary()
    expect(order.findIndex((c) => c.startsWith('make clean'))).toBeGreaterThan(order.findIndex((c) => c.startsWith('cmake')))
    expect(order.findIndex((c) => c.startsWith('make clean'))).toBeLessThan(order.findIndex((c) => c.startsWith('make -j')))
  })

  it('starts clean when the source changed', async () => {
    await installLwe(fakeWindow().win)
    fs.writeFileSync(path.join(buildDir, 'old-object'), 'x')
    h.repoUrl = path.join(h.root, 'other-source')
    fs.mkdirSync(h.repoUrl, { recursive: true })
    await installLwe(fakeWindow().win)
    expect(fs.existsSync(path.join(buildDir, 'old-object'))).toBe(false)
  })

  it('discards a cmake cache that points into an AppImage mount', async () => {
    fs.mkdirSync(path.join(buildDir, 'build'), { recursive: true })
    await installLwe(fakeWindow().win)
    fs.writeFileSync(path.join(buildDir, 'build', 'CMakeCache.txt'), 'CMAKE_HOME=/tmp/.mount_abc123/usr\n')
    const { win, sent } = fakeWindow()
    await installLwe(win)
    expect(fs.existsSync(path.join(buildDir, 'build', 'CMakeCache.txt'))).toBe(false)
    expect(sent.some((s) => s.stage === 'building' && s.percentage === 20)).toBe(true)
  })

  it('discards a cmake cache that linked a bundled libEGL.so but keeps one with the system link', async () => {
    const libs = path.join(h.root, 'egl-libs')
    fs.mkdirSync(libs, { recursive: true })
    fs.writeFileSync(path.join(libs, 'libEGL.so'), 'bundled')
    fs.writeFileSync(path.join(libs, 'libEGL.so.1.1.0'), 'system')
    fs.mkdirSync(path.join(libs, 'sys'), { recursive: true })
    fs.writeFileSync(path.join(libs, 'sys', 'libEGL.so.1.1.0'), 'system')
    fs.symlinkSync('libEGL.so.1.1.0', path.join(libs, 'sys', 'libEGL.so'))

    fs.mkdirSync(path.join(buildDir, 'build'), { recursive: true })
    await installLwe(fakeWindow().win)
    const cache = path.join(buildDir, 'build', 'CMakeCache.txt')

    fs.writeFileSync(cache, `OPENGL_egl_LIBRARY:FILEPATH=${path.join(libs, 'sys', 'libEGL.so')}\n`)
    await installLwe(fakeWindow().win)
    expect(fs.existsSync(cache)).toBe(true)

    fs.writeFileSync(cache, `OPENGL_egl_LIBRARY:FILEPATH=${path.join(libs, 'libEGL.so')}\n`)
    await installLwe(fakeWindow().win)
    expect(fs.existsSync(cache)).toBe(false)
  })

  it('tries once more from a clean cmake cache when a reused build folder fails', async () => {
    fs.mkdirSync(path.join(buildDir, 'build'), { recursive: true })
    await installLwe(fakeWindow().win)
    const cache = path.join(buildDir, 'build', 'CMakeCache.txt')
    fs.writeFileSync(cache, 'CMAKE_BUILD_TYPE:STRING=Release\n')
    let failed = false
    h.failOn = (file) => {
      if (file !== 'make' || failed) return null
      failed = true
      return new Error('stale setting')
    }
    h.calls = []
    const { win, sent } = fakeWindow()
    await installLwe(win)
    expect(fs.existsSync(cache)).toBe(false)
    expect(h.calls.filter((c) => c.file === 'cmake')).toHaveLength(2)
    expect(sent.some((s) => s.stage === 'building' && s.percentage === 20)).toBe(true)
    expect(h.calls.some((c) => c.file === 'pkexec')).toBe(true)
  })

  it('does not repeat a first build that fails', async () => {
    h.failOn = (file) => (file === 'make' ? new Error('broken') : null)
    await installLwe(fakeWindow().win)
    expect(h.calls.filter((c) => c.file === 'make')).toHaveLength(1)
  })
})

describe('buildCleanBuildEnv', () => {
  it('leaves folders with a bundled libEGL.so out of the search paths', () => {
    const bundled = path.join(h.root, 'electron-dir')
    const system = path.join(h.root, 'system-dir')
    fs.mkdirSync(bundled, { recursive: true })
    fs.mkdirSync(system, { recursive: true })
    fs.writeFileSync(path.join(bundled, 'libEGL.so'), 'bundled')
    fs.writeFileSync(path.join(system, 'libEGL.so.1.1.0'), 'system')
    fs.symlinkSync('libEGL.so.1.1.0', path.join(system, 'libEGL.so'))
    const saved = { ...process.env }
    process.env.PATH = `${bundled}:${system}:/usr/bin`
    try {
      expect(buildCleanBuildEnv().PATH).toBe(`${system}:/usr/bin`)
    } finally {
      process.env = saved
    }
  })
})

describe('uninstallLwe', () => {
  it('removes the installed files and the folders of the engine, never those of the system', async () => {
    h.installedAt = '/usr/local/linux-wallpaperengine'
    fs.writeFileSync(path.join(h.root, 'manifest.json'), JSON.stringify({
      files: ['/usr/local/linux-wallpaperengine', '/usr/local/locales/de.pak', '/usr/local/lib64/libkissfft.so', '/usr/local/share/lwe/a/b.txt'],
      symlink: '/usr/local/bin/linux-wallpaperengine'
    }))
    expect((await uninstallLwe()).ok).toBe(true)
    h.installedAt = null
    const [remove, prune] = h.calls.at(-1)!.args[2].split(';')
    expect(remove).toContain('/usr/local/lib64/libkissfft.so')
    expect(remove).toContain('/usr/local/bin/linux-wallpaperengine')
    expect(prune.match(/\/usr\/[^\s'"]+/g)).toEqual(['/usr/local/share/lwe/a', '/usr/local/share/lwe', '/usr/local/locales'])
  })
})
