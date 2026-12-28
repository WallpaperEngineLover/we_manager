import * as fs from 'fs'
import * as path from 'path'
import * as os from 'os'
import type { BrowserWindow } from 'electron'
import { sendInstallProgress } from '../utils/notifyWindow'
import { writeFileAtomicSync } from '../utils/fsync'
import type { LweInstallProgress } from '@shared/types'
import { appImageFreeEnv, isCommandAvailable } from '../utils/platform'
import { runElevated } from '../utils/elevate'
import { getLweManifestPath, getLwePrebuiltDir } from '../utils/paths'
import { isFlatpak } from '../utils/flatpak'
import { isDirSync, resolveLinks } from '../utils/fsutil'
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

function readIfThere(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch {
    return null
  }
}

const cmakeCacheOf = (cmakeBuild: string): string => path.join(cmakeBuild, 'CMakeCache.txt')

/** A cache pointing into an AppImage mount needs a fresh configure */
function dropPoisonedCmakeCache(cmakeBuild: string): boolean {
  const cachePath = cmakeCacheOf(cmakeBuild)
  const cache = readIfThere(cachePath)
  if (cache === null) return false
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

// half a GB with the submodules, git itself gives up on a connection that stands still (cloneSource)
const CLONE_TIMEOUT_MS = 60 * 60_000
// the configure step downloads CEF, and a few cores need far longer than many
const BUILD_TIMEOUT_MS = 3 * 60 * 60_000

const BUILD_DIR = lweBuildDir()
const SOURCE_MARKER = path.join(BUILD_DIR, '.lwe-source-path')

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
  await runElevated(['rm', '-rf', dir])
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

// folders the system comes with, they stay even when nothing else is in them
const SYSTEM_FOLDER = /^(\/usr(\/local(\/(bin|etc|games|include|lib|lib64|libexec|man|sbin|share|src))?)?)?$/

/** Every folder the files are in, deepest first, so that one is empty once its turn comes */
function foldersOf(files: string[]): string[] {
  const folders = new Set<string>()
  for (const file of files) {
    for (let dir = path.dirname(file); dir !== path.dirname(dir) && !SYSTEM_FOLDER.test(dir); dir = path.dirname(dir)) folders.add(dir)
  }
  return [...folders].sort((a, b) => b.length - a.length)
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
  const canReuseBuildCache = isLocalDir && readIfThere(SOURCE_MARKER)?.trim() === repo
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
  fs.writeFileSync(SOURCE_MARKER, repo, 'utf8')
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
    env: { ...process.env, GIT_HTTP_LOW_SPEED_LIMIT: '1000', GIT_HTTP_LOW_SPEED_TIME: '60' },
    timeout: CLONE_TIMEOUT_MS,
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

async function runBuildTool(tool: string, args: string[], cmakeBuild: string, buildEnv: NodeJS.ProcessEnv, timeout = BUILD_TIMEOUT_MS): Promise<void> {
  await execFileAsync(tool, args, { cwd: cmakeBuild, env: buildEnv, timeout, maxBuffer: BUILD_OUTPUT_LIMIT, encoding: 'utf8' })
}

async function runCmake(cmakeBuild: string, buildEnv: NodeJS.ProcessEnv): Promise<void> {
  await runBuildTool('cmake', [
    '..',
    '-DCMAKE_BUILD_TYPE=Release',
    '-DCMAKE_INSTALL_PREFIX=/usr/local',
    '-DCMAKE_C_FLAGS=-Wno-error',
    '-DCMAKE_CXX_FLAGS=-Wno-error',
    ...parseCustomArgs(getLweCmakeArgs() ?? '')
  ], cmakeBuild, buildEnv)
}

// the copy only touches files whose content changed, so make's mtime check is right for them. Everything
// else a reused build dir depends on (the cmake options, the compiler) is tied to a signature: when it changes
// the objects are thrown away (the CEF SDK stays)
async function cleanOnSignatureChange(cmakeBuild: string, buildEnv: NodeJS.ProcessEnv, canReuseBuildCache: boolean): Promise<void> {
  const buildSignature = JSON.stringify([getLweCmakeArgs() ?? '', buildEnv.CC ?? '', buildEnv.CXX ?? '', process.arch])
  const signatureFile = path.join(cmakeBuild, '.lwe-build-signature')
  if (canReuseBuildCache && readIfThere(signatureFile) !== buildSignature) {
    await runBuildTool('make', ['clean'], cmakeBuild, buildEnv, 60_000).catch(() => { })
  }
  fs.writeFileSync(signatureFile, buildSignature, 'utf8')
}

async function runMake(cmakeBuild: string, buildEnv: NodeJS.ProcessEnv): Promise<void> {
  const cores = Math.max(1, os.cpus().length - 1)
  await runBuildTool('make', ['-j', String(cores)], cmakeBuild, buildEnv)
}

async function installBuild(cmakeBuild: string, isLocalDir: boolean): Promise<void> {
  // pkexec changes cwd and PATH
  const pathEnv = process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin'
  const reclaim = isLocalDir
    ? `chown -R ${process.getuid!()}:${process.getgid!()} ${JSON.stringify(BUILD_DIR)}`
    : `rm -rf ${JSON.stringify(BUILD_DIR)}`
  const binary = JSON.stringify(INSTALL_BINARY)
  const installScript = [
    `cd ${JSON.stringify(cmakeBuild)} || exit`,
    `export PATH=${JSON.stringify(pathEnv)}`,
    'make install',
    'status=$?',
    'if [ $status -eq 0 ]; then',
    `  patchelf --set-rpath /usr/local/lib64:/usr/local/lib ${binary} 2>/dev/null`,
    '  ldconfig',
    `  ln -sf ${binary} ${JSON.stringify(INSTALL_LINK)}`,
    `  echo '${INSTALL_MANIFEST_MARKER}'`,
    '  cat install_manifest.txt 2>/dev/null',
    'fi',
    reclaim,
    'exit $status'
  ].join('\n')
  const { stdout: installOutput } = await runElevated(['bash', '-c', installScript])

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
    const hadCache = fs.existsSync(cmakeCacheOf(cmakeBuild))
    try {
      await configureAndMake()
    } catch (err) {
      if (!hadCache) throw err
      send({ stage: 'building', message: t('lwe.discardingCache'), percentage: 20 })
      fs.rmSync(cmakeCacheOf(cmakeBuild), { force: true })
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

  const manifest = readLweManifest()
  let filesToRemove: string[]
  let dirsToPrune: string[] = []

  if (manifest) {
    filesToRemove = [...manifest.files, manifest.symlink]
    dirsToPrune = foldersOf(manifest.files)
  } else {
    const binaryPath = status.path
    const realPath = resolveLinks(binaryPath)

    filesToRemove = [realPath]
    if (realPath !== binaryPath) filesToRemove.push(binaryPath)
  }

  try {
    const script = dirsToPrune.length > 0
      ? `rm -f ${quotedPaths(filesToRemove)}; rmdir --ignore-fail-on-non-empty ${quotedPaths(dirsToPrune)} 2>/dev/null; ldconfig`
      : `rm -f ${quotedPaths(filesToRemove)}; ldconfig`
    await runElevated(['bash', '-c', script])

    try { fs.rmSync(getLweManifestPath(), { force: true }) } catch { }

    resetLweDetection()

    return { ok: true, message: t('lwe.uninstalled') }
  } catch (err) {
    return { ok: false, message: t('lwe.uninstallFailed', { error: (err as Error).message }) }
  }
}
