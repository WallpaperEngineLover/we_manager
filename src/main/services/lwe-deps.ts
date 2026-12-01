import { execFileSync } from 'child_process'
import * as fs from 'fs'
import type { BrowserWindow } from 'electron'
import { sendInstallProgress } from '../utils/notifyWindow'
import type { LweInstallProgress, LinuxDistro } from '@shared/types'
import { elevateCommand } from '../utils/elevate'
import { hostCommand, isFlatpak } from '../utils/flatpak'
import { t } from '../i18n'
import { execFileAsync } from '../utils/exec'
import { PACKAGE_MANAGERS, type KnownDistro } from '../utils/packageManager'

interface OsRelease {
  fields: Record<string, string>
  ids: string[]
  distro: LinuxDistro
}

export function parseOsRelease(release: string): OsRelease {
  const fields: Record<string, string> = {}
  for (const line of release.split('\n')) {
    const match = /^([A-Z_]+)=(.*)$/.exec(line.trim())
    if (match) fields[match[1]] = match[2].replace(/^["']|["']$/g, '')
  }
  const ids = [fields.ID, fields.ID_LIKE].flatMap((value) => (value ?? '').toLowerCase().split(/\s+/)).filter(Boolean)
  return { fields, ids, distro: distroFromIds(ids) }
}

export function parseOsReleaseIds(release: string): string[] {
  return parseOsRelease(release).ids
}

/** this system's /etc/os-release, empty when it can't be read */
export function readOsRelease(): OsRelease {
  try {
    return parseOsRelease(fs.readFileSync('/etc/os-release', 'utf8'))
  } catch {
    return parseOsRelease('')
  }
}

function readOsReleaseIds(): string[] {
  return readOsRelease().ids
}

export function detectDistro(): LinuxDistro {
  return readOsRelease().distro
}

export function distroFromIds(ids: string[]): LinuxDistro {
  for (const id of ids) {
    if (['fedora', 'nobara', 'rhel', 'centos'].includes(id)) return 'fedora'
    if (['arch', 'manjaro', 'endeavouros'].includes(id)) return 'arch'
    if (['debian', 'ubuntu', 'linuxmint', 'pop'].includes(id)) return 'debian'
    if (['suse', 'opensuse', 'opensuse-tumbleweed', 'opensuse-leap', 'opensuse-slowroll', 'sles'].includes(id)) return 'suse'
  }
  return 'unknown'
}

export function isOstreeSystem(): boolean {
  return fs.existsSync('/run/ostree-booted')
}

/** In a Flatpak /etc/os-release is the runtime's, the packages go onto the host */
let cachedHostIds: string[] | undefined

export function hostOsReleaseIds(): string[] {
  if (cachedHostIds) return cachedHostIds
  if (!isFlatpak()) {
    cachedHostIds = readOsReleaseIds()
    return cachedHostIds
  }
  try {
    const [file, args] = hostCommand('cat', ['/etc/os-release'])
    cachedHostIds = parseOsReleaseIds(execFileSync(file, args, { encoding: 'utf8', timeout: 5000 }))
  } catch {
    cachedHostIds = []
  }
  return cachedHostIds
}

export function hostDistro(): LinuxDistro {
  return distroFromIds(hostOsReleaseIds())
}

export function hostIsImmutable(): boolean {
  if (!isFlatpak()) return isOstreeSystem()
  try {
    const [file, args] = hostCommand('test', ['-e', '/run/ostree-booted'])
    execFileSync(file, args, { stdio: 'ignore', timeout: 5000 })
    return true
  } catch {
    return false
  }
}

const DEPS_DEBIAN = [
  'git', 'build-essential', 'cmake', 'pkg-config',
  'libxrandr-dev', 'libxinerama-dev', 'libxcomposite-dev', 'libxdamage-dev', 'libxcursor-dev', 'libxi-dev',
  'libgl-dev', 'libglew-dev', 'freeglut3-dev', 'libsdl2-dev',
  'liblz4-dev', 'libavcodec-dev', 'libavformat-dev', 'libavutil-dev', 'libswscale-dev',
  'libxxf86vm-dev', 'libglm-dev', 'libglfw3-dev',
  'libmpv-dev', 'mpv', 'libpulse-dev', 'libpulse0', 'libfftw3-dev', 'libfreetype-dev', 'libharfbuzz-dev', 'libdbus-1-dev',
  'libwayland-dev', 'wayland-protocols', 'libegl1-mesa-dev',
  'libgmp-dev', 'patchelf',
  // the wallpaper editor
  'qt6-base-dev', 'libqt6opengl6-dev',
  // V8 for scene scripts
  'libnode-dev'
]

// 'ffmpeg' conflicts with ffmpeg-free on Fedora
const DEPS_FEDORA = [
  'git', 'gcc', 'g++', 'cmake', 'pkg-config',
  'libXrandr-devel', 'libXinerama-devel', 'libXcomposite-devel', 'libXdamage-devel', 'libXcursor-devel', 'libXi-devel',
  'mesa-libGL-devel', 'glew-devel', 'freeglut-devel', 'SDL2-devel',
  'lz4-devel', 'ffmpeg-free-devel',
  'libXxf86vm-devel', 'glm-devel', 'glfw-devel',
  'mpv-devel', 'pulseaudio-libs-devel', 'fftw-devel', 'freetype-devel', 'harfbuzz-devel', 'dbus-devel',
  'wayland-devel', 'wayland-protocols-devel', 'mesa-libEGL-devel',
  'gmp-devel', 'patchelf',
  'qt6-qtbase-devel'
]

/** Versioned nodejsNN-devel packages conflict: keep an installed one, else match the newest libnode */
export function nodeDevelPackage(installed: string[]): string | null {
  const names = installed.map((name) => name.trim())
  if (names.some((name) => /^nodejs\d*-devel$/.test(name))) return null

  let best: { name: string; version: number } | undefined
  for (const name of names) {
    const match = /^nodejs(\d*)-libs$/.exec(name)
    if (!match) continue
    const version = match[1] ? Number(match[1]) : 0
    if (!best || version > best.version) best = { name: `nodejs${match[1]}-devel`, version }
  }
  return best?.name ?? 'nodejs-devel'
}

export function quotedPaths(paths: string[]): string {
  return paths.map((p) => JSON.stringify(p)).join(' ')
}

function installedNodePackages(): string[] {
  try {
    return execFileSync('rpm', ['-qa', '--qf', '%{NAME}\n', 'nodejs*-libs', 'nodejs*-devel'], {
      encoding: 'utf8',
      timeout: 10_000
    }).split('\n')
  } catch {
    return []
  }
}

// SDL2 comes from sdl2-compat, GLFW is libglfw-devel on Leap and glfw-devel on Tumbleweed and nodejs-devel is whichever
// Node.js is the default (V8 for scene scripts), all capabilities. FFmpeg's devel packages are ffmpeg-<N>-lib*-devel, see suseFfmpegDevel
const DEPS_SUSE = [
  'git', 'gcc', 'gcc-c++', 'cmake', 'pkgconf-pkg-config', 'make',
  'libXrandr-devel', 'libXinerama-devel', 'libXcomposite-devel', 'libXdamage-devel', 'libXcursor-devel', 'libXi-devel',
  'Mesa-libGL-devel', 'glew-devel', 'freeglut-devel', 'pkgconfig(sdl2)',
  'liblz4-devel',
  'libXxf86vm-devel', 'glm-devel', 'pkgconfig(glfw3)',
  'mpv-devel', 'libpulse-devel', 'fftw3-devel', 'freetype2-devel', 'harfbuzz-devel', 'dbus-1-devel',
  'wayland-devel', 'wayland-protocols-devel', 'Mesa-libEGL-devel',
  'gmp-devel', 'patchelf', 'nodejs-devel',
  'qt6-base-devel'
]

/**
 * Tumbleweed carries several FFmpeg versions side by side. The engine has to link the one libmpv uses, two FFmpeg
 * ABIs in one process resolve each other's symbols. Needs mpv-devel installed (it pulls libmpv2); null if unreadable.
 */
function suseFfmpegDevel(): string[] | null {
  try {
    const requires = execFileSync('rpm', ['-q', '--requires', 'libmpv2'], { encoding: 'utf8', timeout: 10_000 })
    const soname = /libavcodec\.so\.\d+/.exec(requires)?.[0]
    if (!soname) return null
    const version = execFileSync('rpm', ['-q', '--qf', '%{VERSION}\n', '--whatprovides', `${soname}()(64bit)`], {
      encoding: 'utf8',
      timeout: 10_000
    }).split('\n')[0]
    const major = /^(\d+)\./.exec(version)?.[1]
    if (!major) return null
    return ['avcodec', 'avformat', 'avutil', 'swscale', 'swresample'].map((lib) => `ffmpeg-${major}-lib${lib}-devel`)
  } catch {
    return null
  }
}

const DEPS_ARCH = [
  'git', 'base-devel', 'cmake', 'pkg-config',
  'glew', 'freeglut', 'sdl2', 'lz4', 'ffmpeg',
  'glm', 'glfw', 'mpv', 'libpulse', 'fftw', 'freetype2', 'harfbuzz', 'dbus',
  'libxrandr', 'libxinerama', 'libxcomposite', 'libxdamage', 'libxcursor', 'libxi', 'libxxf86vm',
  'wayland', 'wayland-protocols', 'mesa',
  'gmp', 'patchelf',
  'qt6-base'
]

function depPackages(distro: KnownDistro): string[] {
  switch (distro) {
    case 'debian':
      return DEPS_DEBIAN
    case 'fedora': {
      const nodeDevel = nodeDevelPackage(installedNodePackages())
      return nodeDevel ? [...DEPS_FEDORA, nodeDevel] : DEPS_FEDORA
    }
    case 'suse':
      return DEPS_SUSE
    case 'arch':
      return DEPS_ARCH
  }
}

export async function installLweDeps(win: BrowserWindow): Promise<boolean> {
  const send = (progress: LweInstallProgress) => {
    sendInstallProgress(win, progress)
  }

  if (isFlatpak()) {
    send({ stage: 'error', message: t('lwe.flatpakManaged'), percentage: 0 })
    return false
  }

  const distro = detectDistro()
  if (distro === 'unknown') {
    send({
      stage: 'error',
      message: t('lwe.noDistroDeps'),
      percentage: 0
    })
    return false
  }

  if (isOstreeSystem()) {
    send({
      stage: 'error',
      message: t('lwe.imageBasedSystem'),
      percentage: 0
    })
    return false
  }

  const manager = PACKAGE_MANAGERS[distro]
  const options = { lenient: true, syncDatabase: needsSyncDatabase(distro) }
  let packages = depPackages(distro)

  const elevate = elevateCommand()

  if (distro === 'suse') {
    try {
      await execFileAsync(elevate, [manager.bin, ...manager.installArgs(['mpv-devel'], options)], { timeout: 600_000 })
    } catch (err) {
      send({ stage: 'error', message: t('lwe.depsFailed', { error: (err as Error).message }), percentage: 0 })
      return false
    }
    packages = [...packages, ...(suseFfmpegDevel() ?? ['pkgconfig(libavcodec)', 'pkgconfig(libavformat)', 'pkgconfig(libavutil)', 'pkgconfig(libswscale)', 'pkgconfig(libswresample)'])]
  }

  send({
    stage: 'installing-deps',
    message: t('lwe.installingPackages', { count: packages.length, manager: manager.bin }),
    percentage: 10
  })

  try {
    await execFileAsync(elevate, [manager.bin, ...manager.installArgs(packages, options)], {
      timeout: 600_000
    })
    // libnode is AUR only on Arch, the settings page has a button for the CI's prebuilt package; openSUSE Leap's Node.js packages have no shared library at all
    const libnodeMissing = distro === 'arch' && !fs.existsSync('/usr/lib/libnode.so')
    const suseNoV8 = distro === 'suse' && !fs.readdirSync('/usr/lib64').some((name) => name.startsWith('libnode.so'))
    send({
      stage: 'done',
      message: libnodeMissing
        ? t('lwe.depsInstalledNoV8')
        : suseNoV8
          ? t('lwe.depsInstalledNoV8Suse')
          : t('lwe.depsInstalled'),
      percentage: 100
    })
    return true
  } catch (err) {
    send({
      stage: 'error',
      message: t('lwe.depsFailed', { error: (err as Error).message }),
      percentage: 0
    })
    return false
  }
}

/** the repositories of pacman.conf's [sections] (no [options]), Include lines are not followed */
export function parsePacmanRepos(conf: string): string[] {
  return conf.split('\n')
    .map(line => /^\[([^\]]+)\]\s*$/.exec(line.trim())?.[1])
    .filter((name): name is string => name !== undefined && name !== 'options')
}

/** true when every configured repository has its database, one missing (Garuda ships a stale chaotic-aur one) breaks `-S` */
export function pacmanHasSyncDatabases(): boolean {
  try {
    const present = new Set(fs.readdirSync('/var/lib/pacman/sync'))
    let repos: string[] = []
    try {
      repos = execFileSync('pacman-conf', ['--repo-list'], { encoding: 'utf8' }).split('\n').map(name => name.trim()).filter(Boolean)
    } catch {
      repos = parsePacmanRepos(fs.readFileSync('/etc/pacman.conf', 'utf8'))
    }
    if (repos.length === 0) return [...present].some((name) => name.endsWith('.db'))
    return repos.every((repo) => present.has(`${repo}.db`))
  } catch {
    return false
  }
}

export function needsSyncDatabase(distro: LinuxDistro): boolean {
  return distro === 'arch' && !pacmanHasSyncDatabases()
}
