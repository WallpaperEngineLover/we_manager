import * as fs from 'fs'
import * as path from 'path'
import * as os from 'os'
import type { BrowserWindow } from 'electron'
import { sendInstallProgress } from '../utils/notifyWindow'
import { writeFileAtomicSync } from '../utils/fsync'
import type { LweInstallProgress } from '@shared/types'
import { appImageFreeEnv, isCommandAvailable } from '../utils/platform'
import { elevateCommand } from '../utils/elevate'
import { getLweManifestPath, getLwePrebuiltDir } from '../utils/paths'
import { isFlatpak } from '../utils/flatpak'
import { isDirSync } from '../utils/fsutil'
import { isOwnDirectory, lweBuildDir } from '../utils/buildDir'
import { getLweRepoUrl, getLweRepoBranch, getLweCmakeArgs } from './config.service'
import { DEFAULT_LWE_REPO } from '@shared/constants'
import { t } from '../i18n'
import { execFileAsync } from '../utils/exec'
import { parseCustomArgs } from './lwe-args'
import { getLweStatus, isPrebuiltPath } from './lwe-binary'
import { resetLweDetection } from './lwe-features'
import { stopLwe } from './lwe-instances'
import { quotedPaths } from './lwe-deps'

const LOCAL_SOURCE_EXCLUDES = [
  '/.git', '/build', '/build-*', '/cmake-build-*', '/.cache', '/result', '/result-*', '/.idea', '/.vscode', '/.zed',
  '__pycache__'
]

const tarExclude = (pattern: string): string =>
  `--exclude=${pattern.startsWith('/') ? `.${pattern}` : pattern}`

/** CEF's and Electron's own EGL is a real file named libEGL.so, the system's is a link to libEGL.so.1.x */
function isBundledEgl(file: string): boolean {
  try {
    return path.basename(fs.realpathSync(file)) === 'libEGL.so'
  } catch {
    return false
  }
}

function holdsBundledEgl(entry: string): boolean {
  return entry.startsWith('/') && isBundledEgl(path.join(entry, 'libEGL.so'))
}

// AppRun points LD_LIBRARY_PATH etc. into /tmp/.mount_*, which CMake would cache.
// find_library also searches PATH, which picked up Electron's bundled libEGL.so
export function buildCleanBuildEnv(): NodeJS.ProcessEnv {
  return appImageFreeEnv(process.env, {
    dropVars: ['LD_LIBRARY_PATH', 'LD_PRELOAD', 'APPDIR', 'APPIMAGE', 'OWD', 'ARGV0'],
    alsoUnwanted: holdsBundledEgl
  })
}

/** A cache pointing into an AppImage mount needs a fresh configure */
function dropPoisonedCmakeCache(cmakeBuild: string): boolean {
  const cachePath = path.join(cmakeBuild, 'CMakeCache.txt')
  let cache: string
  try { cache = fs.readFileSync(cachePath, 'utf8') } catch { return false }
  if (!/\/tmp\/\.mount_[^/\s]+/.test(cache) && !cacheLinksBundledEgl(cache)) return false
  fs.rmSync(cachePath, { force: true })
  return true
}

/** An earlier configure that found CEF's or Electron's libEGL.so built an engine that cannot render headless */
function cacheLinksBundledEgl(cache: string): boolean {
  for (const match of cache.matchAll(/^(?:OPENGL_egl_LIBRARY|LWE_EGL_LIBRARY):\w+=(.+)$/gm)) {
    if (isBundledEgl(match[1].trim())) return true
  }
  return false
}

const BUILD_DIR = lweBuildDir()

async function removeBuildDir(dir: string): Promise<void> {
  if (!fs.existsSync(dir)) return
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 60 })
    return
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if (code !== 'EACCES' && code !== 'ENOTEMPTY' && code !== 'EPERM') throw err
  }
  // root only deletes what is ours: files a make install left root-owned inside our folder, not somebody else's
  // folder or a link
  if (!isOwnDirectory(dir)) throw new Error(`${dir} is not a folder of yours, not removing it as root.`)
  const elevate = elevateCommand()
  await execFileAsync(elevate, ['rm', '-rf', dir], { timeout: 30_000, encoding: 'utf8' })
}

interface LweInstallManifest {
  files: string[]
  symlink: string
}

function readLweManifest(): LweInstallManifest | undefined {
  try {
    const parsed = JSON.parse(fs.readFileSync(getLweManifestPath(), 'utf8')) as LweInstallManifest
    if (Array.isArray(parsed.files) && typeof parsed.symlink === 'string') return parsed
  } catch { }
  return undefined
}

function writeLweManifest(manifest: LweInstallManifest): void {
  try {
    writeFileAtomicSync(getLweManifestPath(), JSON.stringify(manifest, null, 2))
  } catch { }
}

const BUILD_TOOLS = ['git', 'cmake', 'make', 'pkg-config']

const BUILD_OUTPUT_LIMIT = 10 * 1024 * 1024

const INSTALL_MANIFEST_MARKER = '###LWE_INSTALL_MANIFEST###'

const INSTALL_BINARY = '/usr/local/linux-wallpaperengine'

const INSTALL_LINK = '/usr/local/bin/linux-wallpaperengine'

type SendProgress = (progress: LweInstallProgress) => void

interface BuildSource {
  repo: string
  branch: string | null
  isLocalDir: boolean
}

function resolveBuildSource(): BuildSource {
  let repo = getLweRepoUrl() ?? DEFAULT_LWE_REPO
  if (repo.startsWith('~/')) repo = path.join(os.homedir(), repo.slice(2))
  return { repo, branch: getLweRepoBranch(), isLocalDir: isDirSync(repo) }
}

// keep CEF's ~2GB download and objects for the same local source
async function prepareBuildDir({ repo, isLocalDir }: BuildSource): Promise<boolean> {
  const sourceMarker = path.join(BUILD_DIR, '.lwe-source-path')
  const canReuseBuildCache = isLocalDir && (() => {
    try { return fs.readFileSync(sourceMarker, 'utf8').trim() === repo } catch { return false }
  })()
  if (!canReuseBuildCache) {
    await removeBuildDir(BUILD_DIR)
  }
  // private, the install runs this tree's make as root
  fs.mkdirSync(BUILD_DIR, { recursive: true, mode: 0o700 })
  return canReuseBuildCache
}

async function copyLocalSource(repo: string): Promise<void> {
  if (isCommandAvailable('rsync')) {
    // --no-times: old source mtimes could make make skip a changed file in a reused dir. --checksum: without it
    // every file differs in mtime from its copy and is transferred again, which made every file newer than its
    // object. Now only the files whose content changed are written (and get a fresh mtime), the rest stays old
    await execFileAsync('rsync', [
      '-a', '--no-times', '--checksum', '--delete', ...LOCAL_SOURCE_EXCLUDES.map((e) => `--exclude=${e}`),
      `${repo}/`, `${BUILD_DIR}/`
    ], { timeout: 120_000, maxBuffer: BUILD_OUTPUT_LIMIT })
  } else {
    // -m, same reason as --no-times
    await execFileAsync('bash', [
      '-c',
      'tar -C "$1" "${@:3}" -cf - . | tar -C "$2" -xmf -',
      'bash', repo, BUILD_DIR, ...LOCAL_SOURCE_EXCLUDES.map(tarExclude)
    ], { timeout: 120_000, maxBuffer: BUILD_OUTPUT_LIMIT })
  }
  fs.writeFileSync(path.join(BUILD_DIR, '.lwe-source-path'), repo, 'utf8')
}

async function cloneSource({ repo, branch }: BuildSource, send: SendProgress): Promise<void> {
  const cloneArgs = ['clone', '--depth', '1', '--recursive']
  if (branch) cloneArgs.push('--branch', branch)
  cloneArgs.push(repo, BUILD_DIR)

  send({
    stage: 'cloning',
    message: branch ? t('lwe.cloningBranch', { repo, branch }) : t('lwe.cloning', { repo }),
    percentage: 5
  })
  await execFileAsync('git', cloneArgs, {
    timeout: 120_000,
    maxBuffer: BUILD_OUTPUT_LIMIT
  })
}

async function fetchBuildSource(source: BuildSource, send: SendProgress): Promise<void> {
  if (source.isLocalDir) {
    // copy the working tree so uncommitted edits are built
    send({ stage: 'cloning', message: t('lwe.copyingSource', { repo: source.repo }), percentage: 5 })
    await copyLocalSource(source.repo)
  } else {
    await cloneSource(source, send)
  }
  // rsync -a gave it the source folder's mode
  fs.chmodSync(BUILD_DIR, 0o700)
}

async function runCmake(cmakeBuild: string, buildEnv: NodeJS.ProcessEnv): Promise<void> {
  await execFileAsync('cmake', [
    '..',
    '-DCMAKE_BUILD_TYPE=Release',
    '-DCMAKE_INSTALL_PREFIX=/usr/local',
    '-DCMAKE_C_FLAGS=-Wno-error',
    '-DCMAKE_CXX_FLAGS=-Wno-error',
    ...parseCustomArgs(getLweCmakeArgs() ?? '')
  ], {
    cwd: cmakeBuild,
    env: buildEnv,
    timeout: 600_000,
    maxBuffer: BUILD_OUTPUT_LIMIT,
    encoding: 'utf8'
  })
}

// the copy only touches files whose content changed, so make's mtime check is right for them. Everything
// else a reused build dir depends on (the cmake options, the compiler) is tied to a signature: when it changes
// the objects are thrown away (the CEF SDK stays)
async function cleanOnSignatureChange(cmakeBuild: string, buildEnv: NodeJS.ProcessEnv, canReuseBuildCache: boolean): Promise<void> {
  const buildSignature = JSON.stringify([getLweCmakeArgs() ?? '', buildEnv.CC ?? '', buildEnv.CXX ?? '', process.arch])
  const signatureFile = path.join(cmakeBuild, '.lwe-build-signature')
  const previousSignature = (() => {
    try { return fs.readFileSync(signatureFile, 'utf8') } catch { return null }
  })()
  if (canReuseBuildCache && previousSignature !== buildSignature) {
    await execFileAsync('make', ['clean'], {
      cwd: cmakeBuild,
      env: buildEnv,
      timeout: 60_000,
      maxBuffer: BUILD_OUTPUT_LIMIT,
      encoding: 'utf8'
    }).catch(() => { })
  }
  fs.writeFileSync(signatureFile, buildSignature, 'utf8')
}

async function runMake(cmakeBuild: string, buildEnv: NodeJS.ProcessEnv): Promise<void> {
  const cores = Math.max(1, os.cpus().length - 1)
  await execFileAsync('make', ['-j', String(cores)], {
    cwd: cmakeBuild,
    env: buildEnv,
    timeout: 600_000,
    maxBuffer: BUILD_OUTPUT_LIMIT,
    encoding: 'utf8'
  })
}

async function installBuild(cmakeBuild: string, isLocalDir: boolean): Promise<void> {
  const installTool = elevateCommand()
  // pkexec changes cwd and PATH
  const pathEnv = process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin'
  const reclaim = isLocalDir
    ? `chown -R ${process.getuid!()}:${process.getgid!()} ${JSON.stringify(BUILD_DIR)}`
    : `rm -rf ${JSON.stringify(BUILD_DIR)}`
  const installScript = `cd ${JSON.stringify(cmakeBuild)} && export PATH=${JSON.stringify(pathEnv)} && make install && patchelf --set-rpath /usr/local/lib64:/usr/local/lib ${JSON.stringify(INSTALL_BINARY)} 2>/dev/null; ldconfig; ln -sf ${JSON.stringify(INSTALL_BINARY)} ${JSON.stringify(INSTALL_LINK)} || true; echo ${INSTALL_MANIFEST_MARKER}; cat install_manifest.txt 2>/dev/null; ${reclaim}`
  const { stdout: installOutput } = await execFileAsync(installTool, ['bash', '-c', installScript], {
    timeout: 120_000,
    maxBuffer: 5 * 1024 * 1024,
    encoding: 'utf8'
  })

  const manifestIdx = installOutput.indexOf(INSTALL_MANIFEST_MARKER)
  if (manifestIdx !== -1) {
    const installedFiles = installOutput.slice(manifestIdx + INSTALL_MANIFEST_MARKER.length)
      .split('\n').map(l => l.trim()).filter(Boolean)
    if (installedFiles.length > 0) {
      writeLweManifest({ files: installedFiles, symlink: INSTALL_LINK })
    }
  }
}

function buildFailureExcerpt(err: unknown): string {
  const e = err as Error & { stdout?: string; stderr?: string }
  const fullMsg = e.message ?? String(err)
  const combined = [e.stdout, e.stderr].filter(Boolean).join('\n')
  const lines = (combined || fullMsg).split('\n')

  const compilerErrors = lines.filter(
    (l: string) => /:\d+:\d+: (?:fatal )?error:/i.test(l) || /^\/.*error:/i.test(l) ||
      /undefined reference/i.test(l) || /ld returned/i.test(l) ||
      /collect2: error/i.test(l)
  )
  const otherErrors = lines.filter(
    (l: string) => /CMake Error/i.test(l) || /No such file or directory/i.test(l) ||
      /Permission denied/i.test(l) || /cannot create/i.test(l) ||
      /fatal:/i.test(l) || /failed to/i.test(l)
  )

  let excerpt: string
  if (compilerErrors.length > 0) {
    excerpt = compilerErrors.slice(0, 10).join('\n')
  } else if (otherErrors.length > 0) {
    excerpt = otherErrors.slice(0, 8).join('\n')
  } else {
    excerpt = lines.filter((l: string) => l.trim() && !/^make\[\d+\]: (Entering|Leaving)/i.test(l))
      .slice(-30).join('\n')
  }
  return `${t('lwe.buildFailed')}\n${excerpt.trim() || fullMsg}`
}

export async function installLwe(win: BrowserWindow): Promise<void> {
  const send: SendProgress = (progress) => {
    sendInstallProgress(win, progress)
  }

  if (isFlatpak()) {
    send({ stage: 'error', message: t('lwe.flatpakManaged'), percentage: 0 })
    return
  }

  let isLocalDir = false

  try {
    send({ stage: 'cloning', message: t('lwe.checkingDeps'), percentage: 0 })

    const missingDeps = BUILD_TOOLS.filter((dep) => !isCommandAvailable(dep))
    if (missingDeps.length > 0) {
      send({
        stage: 'error',
        message: t('lwe.missingDeps', { deps: missingDeps.join(', ') }),
        percentage: 0
      })
      return
    }

    const source = resolveBuildSource()
    isLocalDir = source.isLocalDir
    const canReuseBuildCache = await prepareBuildDir(source)
    await fetchBuildSource(source, send)

    const cmakeBuild = path.join(BUILD_DIR, 'build')
    fs.mkdirSync(cmakeBuild, { recursive: true })
    if (dropPoisonedCmakeCache(cmakeBuild)) {
      send({ stage: 'building', message: t('lwe.discardingCache'), percentage: 20 })
    }

    const buildEnv = buildCleanBuildEnv()

    const configureAndMake = async (): Promise<void> => {
      send({ stage: 'building', message: t('lwe.runningCmake'), percentage: 25 })
      await runCmake(cmakeBuild, buildEnv)
      await cleanOnSignatureChange(cmakeBuild, buildEnv, canReuseBuildCache)

      send({ stage: 'building', message: t('lwe.compiling'), percentage: 40 })
      await runMake(cmakeBuild, buildEnv)
    }

    // a reused build folder can keep a setting an older engine or environment left behind: once more from a clean cache
    const hadCache = fs.existsSync(path.join(cmakeBuild, 'CMakeCache.txt'))
    try {
      await configureAndMake()
    } catch (err) {
      if (!hadCache) throw err
      send({ stage: 'building', message: t('lwe.discardingCache'), percentage: 20 })
      fs.rmSync(path.join(cmakeBuild, 'CMakeCache.txt'), { force: true })
      await configureAndMake()
    }

    send({ stage: 'building', message: t('lwe.buildComplete'), percentage: 80 })

    send({ stage: 'installing', message: t('lwe.installingSudo'), percentage: 85 })
    await installBuild(cmakeBuild, isLocalDir)

    // a downloaded release would shadow the new build
    fs.rmSync(getLwePrebuiltDir(), { recursive: true, force: true })
    resetLweDetection()

    const status = getLweStatus()
    if (status.installed) {
      send({ stage: 'done', message: t('lwe.installed'), percentage: 100 })
    } else {
      send({
        stage: 'error',
        message: t('lwe.notInPath'),
        percentage: 100
      })
    }
  } catch (err) {
    // a local repo keeps its build dir so a retry stays incremental
    if (!isLocalDir) {
      try {
        await removeBuildDir(BUILD_DIR)
      } catch { }
    }

    send({
      stage: 'error',
      message: buildFailureExcerpt(err),
      percentage: 0
    })
  }
}

export async function uninstallLwe(): Promise<{ ok: boolean; message: string }> {
  if (isFlatpak()) return { ok: false, message: t('lwe.flatpakManaged') }
  const status = getLweStatus()
  if (!status.installed || !status.path) {
    return { ok: false, message: t('lwe.notInstalled') }
  }
  if (status.managedBy) {
    return { ok: false, message: t('lwe.managedBy', { owner: status.managedBy }) }
  }

  await stopLwe()

  if (isPrebuiltPath(status.path)) {
    try {
      fs.rmSync(getLwePrebuiltDir(), { recursive: true, force: true })
    } catch (err) {
      return { ok: false, message: t('lwe.uninstallFailed', { error: (err as Error).message }) }
    }
    resetLweDetection()
    return { ok: true, message: t('lwe.uninstalled') }
  }

  const elevate = elevateCommand()

  const manifest = readLweManifest()
  let filesToRemove: string[]
  let dirsToPrune: string[] = []

  if (manifest) {
    filesToRemove = [...manifest.files, manifest.symlink]
    // deepest first, so a dir only prunes once its own contents are gone
    dirsToPrune = [...new Set(manifest.files.map(f => path.dirname(f)))].sort((a, b) => b.length - a.length)
  } else {
    const binaryPath = status.path
    let realPath: string
    try {
      realPath = fs.realpathSync(binaryPath)
    } catch {
      realPath = binaryPath
    }

    filesToRemove = [realPath]
    if (realPath !== binaryPath) filesToRemove.push(binaryPath)

    const binDir = path.dirname(realPath)
    const libDir = path.join(binDir, 'lib')
    if (fs.existsSync(libDir)) {
      try {
        const entries = fs.readdirSync(libDir)
        if (entries.some(e => e.includes('cef') || e.includes('wallpaper'))) {
          filesToRemove.push(libDir)
        }
      } catch { }
    }
  }

  try {
    const script = dirsToPrune.length > 0
      ? `rm -f ${quotedPaths(filesToRemove)}; rmdir --ignore-fail-on-non-empty -p ${quotedPaths(dirsToPrune)} 2>/dev/null; ldconfig`
      : `rm -f ${quotedPaths(filesToRemove)}; ldconfig`
    await execFileAsync(elevate, ['bash', '-c', script], {
      timeout: 60_000,
      encoding: 'utf8'
    })

    try { fs.rmSync(getLweManifestPath(), { force: true }) } catch { }

    resetLweDetection()

    return { ok: true, message: t('lwe.uninstalled') }
  } catch (err) {
    return { ok: false, message: t('lwe.uninstallFailed', { error: (err as Error).message }) }
  }
}
