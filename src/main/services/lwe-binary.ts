import * as fs from 'fs'
import * as path from 'path'
import * as os from 'os'
import type { LweStatus } from '@shared/types'
import { findCommand, getWaylandDisplay, sessionEnv } from '../utils/platform'
import { getWorkshopPath, getLwePrebuiltDir, getSteamRoots } from '../utils/paths'
import { isFlatpak } from '../utils/flatpak'
import { isDirSync, isExecutableFile, resolveLinks } from '../utils/fsutil'
import { isInsideDir } from '../utils/contained'
import { owningPackage } from '../utils/packages'
import { writeFileAtomicSync } from '../utils/fsync'
import { getLoader, getScriptLimits } from './config.service'

const LWE_BINARY = 'linux-wallpaperengine'

const LWE_SEARCH_PATHS = [
  path.join(os.homedir(), 'projects', 'private', 'linux-wallpaperengine', 'build', 'output', 'linux-wallpaperengine'),
  path.join(os.homedir(), 'projects', 'linux-wallpaperengine', 'build', 'output', 'linux-wallpaperengine'),
  // a downloaded release wins over a source install
  path.join(getLwePrebuiltDir(), 'linux-wallpaperengine'),
  '/usr/local/bin/linux-wallpaperengine',
  '/usr/local/linux-wallpaperengine',
  '/usr/bin/linux-wallpaperengine',
  path.join(os.homedir(), '.local', 'bin', 'linux-wallpaperengine'),
  path.join(os.homedir(), 'bin', 'linux-wallpaperengine'),
  '/opt/linux-wallpaperengine/linux-wallpaperengine'
]

const FLATPAK_LWE_BINARY = '/app/bin/linux-wallpaperengine'

export function findLweBinary(): string | undefined {
  if (isFlatpak()) return fs.existsSync(FLATPAK_LWE_BINARY) ? FLATPAK_LWE_BINARY : undefined
  return LWE_SEARCH_PATHS.find(isExecutableFile) ?? findCommand(LWE_BINARY)
}

export interface PrebuiltRelease {
  tag: string
  asset: string
  incomplete?: boolean
}

export function readPrebuiltRelease(): PrebuiltRelease | undefined {
  try {
    return JSON.parse(fs.readFileSync(path.join(getLwePrebuiltDir(), '.release'), 'utf8')) as PrebuiltRelease
  } catch {
    return undefined
  }
}

export function isPrebuiltPath(p: string): boolean {
  return isInsideDir(getLwePrebuiltDir(), p)
}

/** Libraries can also go missing after an install that found them all */
export function notePrebuiltCannotStart(): void {
  const found = findLweBinary()
  if (!found || !isPrebuiltPath(found)) return
  const release = readPrebuiltRelease()
  if (!release?.tag || release.incomplete) return
  try {
    writeFileAtomicSync(path.join(getLwePrebuiltDir(), '.release'), JSON.stringify({ ...release, incomplete: true }))
  } catch (err) {
    console.warn('[LWE] Could not note that the engine does not start:', (err as Error).message)
  }
}

let ownerCache: { path: string; owner: string | undefined } | undefined

export function forgetBinaryDetection(): void {
  ownerCache = undefined
}

export function lwePackageOwner(binary: string): string | undefined {
  const real = resolveLinks(binary)
  if (ownerCache?.path === real) return ownerCache.owner
  let owner: string | undefined
  if (isFlatpak() && real.startsWith('/app/')) {
    owner = 'the Flatpak'
  } else if (real.startsWith('/nix/store/')) {
    owner = 'Nix'
  } else {
    const pkg = owningPackage(real)
    if (pkg) owner = `${pkg.manager} (${pkg.name})`
  }
  ownerCache = { path: real, owner }
  return owner
}

export function getLweStatus(): LweStatus {
  const found = findLweBinary()
  if (!found) return { installed: false }
  const release = isPrebuiltPath(found) ? readPrebuiltRelease() : undefined
  const managedBy = isPrebuiltPath(found) ? undefined : lwePackageOwner(found)
  return {
    installed: true,
    path: found,
    ...(release?.tag ? { version: release.tag, asset: release.asset } : {}),
    ...(release?.incomplete ? { incomplete: true } : {}),
    ...(managedBy ? { managedBy } : {})
  }
}

export function findWeAssetsDir(): string | undefined {
  const workshopPath = getWorkshopPath()
  // the workshop path ends in .../steamapps/workshop/content/431960, the assets sit in .../steamapps/common/wallpaper_engine/assets
  const steamappsIdx = workshopPath.lastIndexOf(path.join('steamapps', 'workshop'))
  if (steamappsIdx !== -1) {
    const steamappsRoot = workshopPath.substring(0, steamappsIdx + 'steamapps'.length)
    const assetsDir = path.join(steamappsRoot, 'common', 'wallpaper_engine', 'assets')
    if (fs.existsSync(assetsDir)) return assetsDir
  }

  return getSteamRoots()
    .map(root => path.join(root, 'steamapps', 'common', 'wallpaper_engine', 'assets'))
    .find(p => fs.existsSync(p))
}

function getLweLibDir(): string {
  const p = findLweBinary()
  return p ? path.dirname(resolveLinks(p)) : '/usr/local'
}

function getLweLdLibraryPath(): string {
  const binDir = getLweLibDir()
  const candidates = [
    // local builds keep their .so files next to the binary
    binDir,
    path.join(binDir, 'lib64'),
    path.join(binDir, 'lib'),
    '/usr/local/lib64',
    '/usr/local/lib'
  ]
  const paths = candidates.filter(isDirSync)
  const existing = process.env.LD_LIBRARY_PATH
  if (existing) paths.push(existing)
  return paths.join(':')
}

export function getLweBinaryPath(): string {
  const p = findLweBinary()
  return p ? resolveLinks(p) : LWE_BINARY
}

export function buildLweEnvVars(): string[] {
  const vars: string[] = []
  // a Nix build brings its own libraries
  const fromNix = getLweBinaryPath().startsWith('/nix/store/')

  if (fromNix) vars.push('-u', 'LD_LIBRARY_PATH', '-u', 'LD_PRELOAD')
  else vars.push(`LD_LIBRARY_PATH=${getLweLdLibraryPath()}`)

  // CEF's bundled libEGL.so next to the binary would shadow Mesa's and break Wayland
  const systemEgl = ['/lib64/libEGL.so.1', '/usr/lib64/libEGL.so.1', '/usr/lib/x86_64-linux-gnu/libEGL.so.1',
    '/usr/lib/libEGL.so.1']
    .find(p => fs.existsSync(p))
  if (systemEgl && !fromNix) vars.push(`LD_PRELOAD=${systemEgl}`)

  const session = sessionEnv()
  const waylandDisplay = getWaylandDisplay()
  if (waylandDisplay) vars.push(`WAYLAND_DISPLAY=${waylandDisplay}`)

  // picks X11/Wayland by this, often unset without a login manager
  const sessionType = session.sessionType || (waylandDisplay ? 'wayland' : undefined)
  if (sessionType) vars.push(`XDG_SESSION_TYPE=${sessionType}`)

  vars.push(...session.compositorVars)

  if (session.display) vars.push(`DISPLAY=${session.display}`)

  vars.push(`XDG_RUNTIME_DIR=${session.runtimeDir}`)

  if (diagnosticStats) vars.push('LWE_FRAME_STATS=1')

  if (getScriptLimits()) vars.push('LWE_SCRIPT_TIMEOUT_MS=5000', 'LWE_SCRIPT_HEAP_MB=512', 'LWE_SCRIPT_BUFFER_MB=512')

  const loader = getLoader()
  if (!loader.textures) vars.push('LWE_NO_TEXTURE_PREFETCH=1')
  if (!loader.shaders) vars.push('LWE_NO_SHADER_WARM=1')
  if (loader.threads > 0) vars.push(`LWE_PREFETCH_THREADS=${loader.threads}`)

  return vars
}

let diagnosticStats = false

/** Engines started while this is on print per-frame timings (LWE_FRAME_STATS), which costs some speed */
export function setDiagnosticStats(on: boolean): void {
  diagnosticStats = on
}
