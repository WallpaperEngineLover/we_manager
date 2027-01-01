import * as fs from 'fs'
import * as path from 'path'
import { compareVersions } from '@shared/updates'
import type { BrowserWindow } from 'electron'
import { sendInstallProgress } from '../utils/notifyWindow'
import { LWE_RELEASE_REPO } from '@shared/constants'
import type { LweInstallProgress, LwePrebuiltTarget } from '@shared/types'
import { isCommandAvailable, detectDesktopEnv } from '../utils/platform'
import { installCommand, PACKAGE_MANAGERS } from '../utils/packageManager'
import { ELEVATED_TIMEOUT_MS, runElevated } from '../utils/elevate'
import { getLwePrebuiltDir } from '../utils/paths'
import { isFlatpak } from '../utils/flatpak'
import { downloadVerified, fetchLatestRelease, fetchReleaseByTag, isVersionTag, type GithubRelease } from '../utils/github'
import { buildCleanBuildEnv } from './lwe-install'
import { findLweBinary, readPrebuiltRelease, type PrebuiltRelease } from './lwe-binary'
import { resetLweDetection } from './lwe-features'
import { isOstreeSystem, needsSyncDatabase, readOsRelease } from './lwe-deps'
import { t } from '../i18n'
import { execFileAsync } from '../utils/exec'
import { writeFileAtomicSync } from '../utils/fsync'
import { lddMissing } from '../utils/ldd'

/** portable: bundles all but desktop libraries, needs glibc 2.35+ */
type PrebuiltDistro = 'ubuntu-26.04' | 'fedora-44' | 'portable'

const DISTRO_LABELS: Record<Exclude<PrebuiltDistro, 'portable'>, string> = {
  'ubuntu-26.04': 'Ubuntu 26.04',
  'fedora-44': 'Fedora 44'
}

function distroLabel(distro: PrebuiltDistro): string {
  return distro === 'portable' ? t('lwe.portableBuild') : DISTRO_LABELS[distro]
}

const PORTABLE_GLIBC = '2.35'

// Fedora installs missing ones by soname instead, so Nobara's ffmpeg isn't swapped for ffmpeg-free
const RUNTIME_DEPS_UBUNTU = [
  'libglew2.2', 'libglu1-mesa', 'libglut3.12', 'libsdl2-2.0-0', 'libx11-6', 'libxrandr2',
  'libavcodec62', 'libavformat62', 'libavutil60', 'libswresample6', 'libswscale9',
  'libdbus-1-3', 'libfreetype6', 'libglfw3', 'libharfbuzz0b', 'liblz4-1', 'libmpv2', 'libpulse0',
  'libwayland-client0', 'libwayland-cursor0', 'libwayland-egl1', 'libegl1', 'libgl1',
  'libnss3', 'libnspr4', 'libatk1.0-0t64', 'libatk-bridge2.0-0t64', 'libatspi2.0-0t64', 'libcups2t64',
  'libxcomposite1', 'libxdamage1', 'libgbm1', 'libxkbcommon0', 'libasound2t64', 'libpango-1.0-0', 'libcairo2',
  'libvulkan1', 'libxi6', 'libxxf86vm1', 'libxinerama1', 'libxcursor1', 'libxrender1', 'libxext6', 'libxfixes3',
  // the editor's Qt 6 (names checked against Ubuntu 26.04's archive)
  'libqt6core6t64', 'libqt6gui6', 'libqt6widgets6', 'libqt6openglwidgets6', 'libqt6opengl6',
  'libqt6dbus6', 'qt6-qpa-plugins', 'qt6-wayland', 'libxkbcommon-x11-0', 'libxcb-cursor0',
  'libnode127'
]

// the portable build leaves the desktop stack to the system (lib/SYSTEM_LIBS), pacman and apt can't install by soname
const RUNTIME_DEPS_ARCH = [
  'nss', 'nspr', 'atk', 'at-spi2-core', 'libcups', 'avahi', 'pango', 'cairo', 'gdk-pixbuf2', 'glib2', 'dbus',
  'libdrm', 'mesa', 'libglvnd', 'vulkan-icd-loader', 'wayland', 'libxkbcommon', 'alsa-lib', 'libpulse',
  'libx11', 'libxcomposite', 'libxdamage', 'libxext', 'libxfixes', 'libxi', 'libxinerama', 'libxrandr',
  'libxrender', 'libxcursor', 'libxxf86vm', 'libxcb', 'libffi', 'libthai', 'pixman', 'systemd-libs', 'util-linux-libs',
  // the editor's xcb platform plugin
  'libxkbcommon-x11'
]

// each entry lists the names across Debian and its derivatives, the first one the archive knows is installed (t64 renames)
const RUNTIME_DEPS_DEBIAN: string[][] = [
  ['libnss3'], ['libnspr4'], ['libatk1.0-0t64', 'libatk1.0-0'], ['libatk-bridge2.0-0t64', 'libatk-bridge2.0-0'],
  ['libatspi2.0-0t64', 'libatspi2.0-0'], ['libcups2t64', 'libcups2'], ['libavahi-client3'], ['libavahi-common3'],
  ['libpango-1.0-0'], ['libpangocairo-1.0-0'], ['libcairo2'], ['libgdk-pixbuf-2.0-0', 'libgdk-pixbuf2.0-0'],
  ['libglib2.0-0t64', 'libglib2.0-0'], ['libdbus-1-3'], ['libdrm2'], ['libgbm1'], ['libegl1'], ['libgl1'],
  ['libvulkan1'], ['libwayland-client0'], ['libwayland-cursor0'], ['libwayland-egl1'], ['libxkbcommon0'],
  ['libasound2t64', 'libasound2'], ['libpulse0'], ['libx11-6'], ['libxcomposite1'], ['libxdamage1'],
  ['libxext6'], ['libxfixes3'], ['libxi6'], ['libxinerama1'], ['libxrandr2'], ['libxrender1'], ['libxcursor1'],
  ['libxxf86vm1'], ['libxcb1'], ['libthai0'],
  // the editor's xcb platform plugin
  ['libxkbcommon-x11-0'], ['libxcb-glx0'], ['libxcb-randr0'], ['libxcb-xkb1'], ['libxcb-sync1']
]

// split packages that must stay at one version but don't depend on each other's version: a database sync plus
// libxkbcommon-x11 alone gave 1.13.3 next to an installed libxkbcommon 1.13.2, and the editor aborted in xkb_context_ref
const ARCH_SAME_VERSION: Record<string, string> = { 'libxkbcommon-x11': 'libxkbcommon' }

/** absent packages plus the installed ones they have to match, which pacman then brings to the same version */
export function withSameVersionPackages(absent: string[]): string[] {
  const packages = new Set(absent)
  for (const name of absent) {
    const base = ARCH_SAME_VERSION[name]
    if (base) packages.add(base)
  }
  return [...packages]
}

/** pacman -T prints the requirements nothing installed satisfies and exits with 127 */
async function absentPacmanPackages(packages: string[]): Promise<string[]> {
  const { stdout } = await execFileAsync('pacman', ['-T', ...packages], { maxBuffer: 1024 * 1024 }).catch((error: { stdout?: unknown }) => {
    if (typeof error.stdout !== 'string') throw error
    return { stdout: error.stdout }
  })
  return stdout.split('\n').map(line => line.trim()).filter(Boolean)
}

async function debianPackageInstalled(name: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync('dpkg-query', ['-W', '-f=${Status}', name])
    return stdout.includes('install ok installed')
  } catch {
    return false
  }
}

async function absentDebianPackages(entries: string[][]): Promise<string[]> {
  const absent: string[] = []
  for (const names of entries) {
    if ((await Promise.all(names.map(debianPackageInstalled))).some(Boolean)) continue
    for (const name of names) {
      try {
        await execFileAsync('apt-cache', ['show', '--no-all-versions', name], { maxBuffer: 5 * 1024 * 1024 })
        absent.push(name)
        break
      } catch { }
    }
  }
  return absent
}

function glibcVersion(): string | undefined {
  // it would look up the host name of every open socket, and this runs once per listed release
  const report = process.report && Object.assign(process.report, { excludeNetwork: true })
  const header = (report?.getReport() as { header?: { glibcVersionRuntime?: string } } | undefined)?.header
  return header?.glibcVersionRuntime
}

function detectPrebuiltDistro(): PrebuiltDistro | undefined {
  const { fields: release, ids } = readOsRelease()
  if (!isOstreeSystem()) {
    // derivatives of Ubuntu 26.04 carry its codename
    if (release.UBUNTU_CODENAME === 'resolute' || (release.ID === 'ubuntu' && release.VERSION_ID === '26.04')) {
      return 'ubuntu-26.04'
    }
    if (ids.includes('fedora') && release.VERSION_ID === '44') return 'fedora-44'
  }
  const glibc = glibcVersion()
  if (glibc && (compareVersions(glibc, PORTABLE_GLIBC) ?? -1) >= 0) return 'portable'
  return undefined
}

function isKdeSession(): boolean {
  return detectDesktopEnv() === 'kde'
}

function assetName(distro: PrebuiltDistro): string {
  return `linux-wallpaperengine-${isKdeSession() ? 'kde' : 'generic'}-${distro}-x86_64.tar.gz`
}

export function getPrebuiltTarget(): LwePrebuiltTarget {
  if (isFlatpak()) {
    return { supported: false, managed: true, reason: t('lwe.flatpakManaged') }
  }
  if (process.arch !== 'x64') {
    return { supported: false, reason: t('lwe.prebuiltX64Only') }
  }
  const distro = detectPrebuiltDistro()
  if (!distro) {
    const glibc = glibcVersion()
    return {
      supported: false,
      reason: glibc
        ? t('lwe.prebuiltGlibcHave', { required: PORTABLE_GLIBC, have: glibc })
        : t('lwe.prebuiltGlibc', { required: PORTABLE_GLIBC })
    }
  }
  return {
    supported: true,
    asset: assetName(distro),
    label: t(isKdeSession() ? 'lwe.prebuiltWithKde' : 'lwe.prebuiltWithoutKde', { build: distroLabel(distro) })
  }
}

export function hasPrebuiltAsset(release: GithubRelease): boolean {
  const target = getPrebuiltTarget()
  if (!target.supported || !target.asset) return false
  const portable = assetName('portable')
  return release.assets.some(a => a.name === target.asset || a.name === portable)
}

async function findMissingLibraries(binary: string): Promise<string[]> {
  // the portable launcher adds its bundled fallback libraries before running ldd
  const portable = fs.existsSync(`${binary}.bin`)
  const { stdout } = await execFileAsync(portable ? binary : 'ldd', portable ? ['--check-libraries'] : [binary], {
    env: buildCleanBuildEnv(),
    encoding: 'utf8',
    maxBuffer: 5 * 1024 * 1024
  })
  return lddMissing(stdout)
}

function manualInstallError(missing: string[]): Error {
  return new Error(`These system libraries are missing: ${missing.join(', ')}. Install the packages providing them with your package manager.`)
}

/** true when layered with rpm-ostree, which needs a reboot */
async function installMissingLibraries(distro: PrebuiltDistro, missing: string[]): Promise<boolean> {
  const bySoname = missing.map(soname => `${soname}()(64bit)`)
  if (isOstreeSystem()) {
    // --allow-inactive: a provider may already be in the base image
    await execFileAsync('rpm-ostree', ['install', '--idempotent', '--allow-inactive', ...bySoname],
      { timeout: ELEVATED_TIMEOUT_MS, maxBuffer: 10 * 1024 * 1024 })
    return true
  }
  const system = readOsRelease().distro
  let command: string[] | undefined
  if (distro === 'ubuntu-26.04') {
    const absent = await absentDebianPackages(RUNTIME_DEPS_UBUNTU.map(name => [name]))
    if (absent.length === 0) throw manualInstallError(missing)
    command = installCommand('debian', absent)
  } else if (system !== 'unknown' && isCommandAvailable(PACKAGE_MANAGERS[system].bin)) {
    let packages = bySoname
    if (system === 'arch') {
      // only what is absent: asking for installed ones would pull newer versions of core packages (a partial upgrade)
      packages = withSameVersionPackages(await absentPacmanPackages(RUNTIME_DEPS_ARCH))
    } else if (system === 'debian') {
      packages = await absentDebianPackages(RUNTIME_DEPS_DEBIAN)
    }
    if (packages.length === 0) throw manualInstallError(missing)
    command = installCommand(system, packages, { syncDatabase: needsSyncDatabase(system) })
  }
  if (!command) throw manualInstallError(missing)
  await runElevated(command)
  return false
}

/** the release when it was looked up as the latest one and is installed */
export async function installLwePrebuilt(win: BrowserWindow, tag?: string): Promise<GithubRelease | undefined> {
  const send = (progress: LweInstallProgress) => {
    sendInstallProgress(win, progress)
  }

  const installDir = getLwePrebuiltDir()
  const archive = `${installDir}.download.tar.gz`
  const staging = `${installDir}.new`
  const previous = `${installDir}.old`
  let putBack = (): void => {}

  try {
    const target = getPrebuiltTarget()
    const distro = detectPrebuiltDistro()
    if (!target.supported || !target.asset || !distro) throw new Error(target.reason ?? 'No prebuilt build fits this system.')

    send({ stage: 'downloading', message: t('lwe.lookingUpRelease'), percentage: 2 })
    if (tag !== undefined && !isVersionTag(tag)) throw new Error(`${tag} is not a version of the engine.`)
    const release = tag ? await fetchReleaseByTag(LWE_RELEASE_REPO, tag) : await fetchLatestRelease(LWE_RELEASE_REPO)
    if (!release) throw new Error(tag ? `${LWE_RELEASE_REPO} has no ${tag} release.` : `${LWE_RELEASE_REPO} has no releases yet.`)
    const portableAsset = assetName('portable')
    const asset = release.assets.find(a => a.name === target.asset) ?? release.assets.find(a => a.name === portableAsset)
    if (!asset) throw new Error(`Release ${release.tag_name} has no ${target.asset}.`)
    const assetDistro: PrebuiltDistro = asset.name === portableAsset ? 'portable' : distro

    const installed = readPrebuiltRelease()
    const binary = path.join(installDir, 'linux-wallpaperengine')
    const upToDate = installed?.tag === release.tag_name && installed.asset === asset.name && fs.existsSync(binary)
    const writeRelease = (dir: string, state: Pick<PrebuiltRelease, 'incomplete'> = {}): void => {
      writeFileAtomicSync(path.join(dir, '.release'), JSON.stringify({ tag: release.tag_name, asset: asset.name, ...state }))
    }

    if (!upToDate) {
      const sizeMb = Math.round(asset.size / 1024 / 1024)
      send({ stage: 'downloading', message: t('lwe.downloadingRelease', { tag: release.tag_name, size: sizeMb }), percentage: 5 })
      fs.mkdirSync(path.dirname(installDir), { recursive: true })
      // checked against the release's size and sha256 before tar sees it
      await downloadVerified(asset, archive, fraction => {
        send({
          stage: 'downloading',
          message: t('lwe.downloadingRelease', { tag: release.tag_name, size: sizeMb }),
          percentage: 5 + Math.round(fraction * 70)
        })
      })

      send({ stage: 'installing', message: t('lwe.unpacking'), percentage: 78 })
      fs.rmSync(staging, { recursive: true, force: true })
      fs.mkdirSync(staging)
      await execFileAsync('tar', ['-xzf', archive, '-C', staging, '--strip-components=1'], { timeout: 300_000 })
      writeRelease(staging, { incomplete: true })

      const hadEngine = findLweBinary() !== undefined
      fs.rmSync(previous, { recursive: true, force: true })
      const replaces = fs.existsSync(installDir)
      // running engines keep their mapped files
      if (replaces) fs.renameSync(installDir, previous)
      // this folder wins over every other install: without its libraries it must not stand in front of a working engine
      putBack = () => {
        if (!hadEngine) return
        fs.rmSync(installDir, { recursive: true, force: true })
        if (replaces) fs.renameSync(previous, installDir)
        resetLweDetection()
      }
      fs.renameSync(staging, installDir)
      fs.rmSync(archive, { force: true })
    }

    const finish = (message: string): void => {
      writeRelease(installDir)
      fs.rmSync(previous, { recursive: true, force: true })
      resetLweDetection()
      send({ stage: 'done', message, percentage: 100 })
    }

    send({ stage: 'installing', message: t('lwe.checkingLibraries'), percentage: 85 })
    let missing = await findMissingLibraries(binary)
    if (missing.length > 0) {
      writeRelease(installDir, { incomplete: true })
      send({
        stage: 'installing',
        message: t('lwe.installingLibraries', { libraries: missing.join(', ') }),
        percentage: 88
      })
      if (await installMissingLibraries(assetDistro, missing)) {
        finish(t('lwe.installedRebootNeeded', { tag: release.tag_name, libraries: missing.join(', ') }))
        return tag ? undefined : release
      }
      missing = await findMissingLibraries(binary)
      if (missing.length > 0) {
        throw new Error(`These system libraries are still missing: ${missing.join(', ')}. Install them with your package manager, or build from source.`)
      }
    }

    finish(upToDate
      ? t('lwe.upToDate', { tag: release.tag_name })
      : t('lwe.installedPrebuilt', { tag: release.tag_name, build: assetDistro === distro && target.label ? target.label : distroLabel('portable') }))
    return tag ? undefined : release
  } catch (err) {
    putBack()
    fs.rmSync(archive, { force: true })
    fs.rmSync(staging, { recursive: true, force: true })
    send({ stage: 'error', message: t('lwe.installFailed', { error: (err as Error).message }), percentage: 0 })
    return undefined
  }
}
