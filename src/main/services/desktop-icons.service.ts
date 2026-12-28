import { execFile, execFileSync, type ChildProcess } from 'child_process'
import * as path from 'path'
import * as fs from 'fs'
import { openStore } from '../utils/safeStore'
import { app } from 'electron'
import { detectDesktopEnv, getWaylandDisplay, isCommandAvailable, isWaylandSession, runningAppImage, sessionEnv } from '../utils/platform'
import { installCommand, type KnownDistro } from '../utils/packageManager'
import { bundledScript, hostPythonSpawnEnv, hostScriptCopy } from '../utils/hostScript'
import { spawnDetached } from '../utils/spawnDetached'
import { ELEVATED_TIMEOUT_MS } from '../utils/elevate'
import { hostCommand, isFlatpak, isHostCommandAvailable } from '../utils/flatpak'
import { getActiveScreens } from './lwe-args'
import { hostDistro, hostIsImmutable, hostOsReleaseIds } from './lwe-deps'
import { getRunningInstances, isLweRunning, onLweLaunched } from './lwe-instances'
import type { DesktopIconsStatus } from '@shared/types'
import { keepNewest } from '../utils/collections'

interface DesktopIconsStoreSchema {
  desktopIconsEnabled: boolean
  desktopIconsAuto?: boolean
  desktopIconsAfterQuit?: boolean
}

const store = openStore<DesktopIconsStoreSchema>({
  defaults: { desktopIconsEnabled: false }
})

let overlayProcesses: ChildProcess[] = []

// an overlay stops the ones an earlier run left on any screen, not its siblings
const OVERLAY_RUN = `${process.pid}-${Date.now()}`

const LAYER_SHELL_DIRS = [
  '/usr/lib64',
  '/usr/lib',
  '/usr/lib/x86_64-linux-gnu',
  '/usr/lib/aarch64-linux-gnu',
  '/usr/local/lib64',
  '/usr/local/lib',
  '/lib64',
  '/lib'
]
const LAYER_SHELL_NAMES = ['libgtk4-layer-shell.so.0', 'libgtk4-layer-shell.so']
const LAYER_SHELL_LIBS = LAYER_SHELL_DIRS.flatMap((dir) => LAYER_SHELL_NAMES.map((name) => `${dir}/${name}`))

const OVERLAY_PACKAGES: Record<KnownDistro, string[]> = {
  fedora: ['gtk4-layer-shell', 'python3-gobject', 'python3-cairo'],
  arch: ['gtk4-layer-shell', 'python-gobject', 'python-cairo'],
  debian: ['gir1.2-gtk4layershell-1.0', 'libgtk4-layer-shell0', 'python3-gi', 'python3-gi-cairo', 'gir1.2-gtk-4.0'],
  suse: ['libgtk4-layer-shell0', 'typelib-1_0-Gtk4LayerShell-1_0', 'python3-gobject', 'python3-cairo', 'typelib-1_0-Gtk-4_0']
}

const WAYLAND_DEV: Partial<Record<KnownDistro, string>> = { fedora: 'wayland-devel', debian: 'libwayland-dev', suse: 'wayland-devel' }

function installDependenciesCommand(withWaylandDev = false): string[] | undefined {
  const distro = hostDistro()
  if (distro === 'unknown') return undefined
  const packages = OVERLAY_PACKAGES[distro]
  const dev = withWaylandDev ? WAYLAND_DEV[distro] : undefined
  return installCommand(distro, dev ? [...packages, dev] : packages)
}

function installDependenciesLine(withWaylandDev = false): string | undefined {
  const command = installDependenciesCommand(withWaylandDev)
  return command && `sudo ${command.join(' ')}`
}

/** Leap 16's repositories have no gtk4-layer-shell at all, neither the library nor the typelib */
function hostIsOpenSuseLeap(): boolean {
  return hostOsReleaseIds().includes('opensuse-leap')
}

export function installDesktopIconsDependencies(): Promise<{ ok: boolean; error?: string }> {
  const install = installDependenciesCommand()
  if (!install) return Promise.resolve({ ok: false, error: 'unknown-distro' })
  if (hostIsImmutable()) return Promise.resolve({ ok: false, error: 'immutable' })
  const hasPkexec = isFlatpak() ? isHostCommandAvailable('pkexec') : isCommandAvailable('pkexec')
  if (!hasPkexec) return Promise.resolve({ ok: false, error: 'no-pkexec' })

  const [file, args] = hostCommand('pkexec', install)
  return new Promise((resolve) => {
    execFile(file, args, { timeout: ELEVATED_TIMEOUT_MS, encoding: 'utf8' }, (err, _stdout, stderr) => {
      if (err) {
        // 126 and 127 are pkexec's dismissed and not-authorized codes
        const code = (err as { code?: number }).code
        if (code === 126 || code === 127) { resolve({ ok: false, error: 'cancelled' }); return; }
        resolve({ ok: false, error: stderr.trim().split('\n').slice(-4).join('\n') || err.message }); return;
      }
      startFailure = null
      if (overlayWanted()) startDesktopIconsOverlay()
      resolve({ ok: true })
    })
  })
}

const WAYLAND_CLIENT = 'libwayland-client'
const WAYLAND_CLIENT_LIBS = LAYER_SHELL_DIRS.map((dir) => `${dir}/${WAYLAND_CLIENT}.so.0`)

/** gtk4-layer-shell 1.0.x dlopen()s the plain libwayland-client.so, which only the -devel package has (Fedora 39: "failed to dlopen libwayland") */
function waylandClientLinkDir(): string {
  return path.join(app.getPath('userData'), 'overlay-lib')
}

function ensureWaylandClientLink(): string | undefined {
  const target = WAYLAND_CLIENT_LIBS.find((p) => fs.existsSync(p))
  if (!target) return undefined
  const dir = waylandClientLinkDir()
  const link = path.join(dir, `${WAYLAND_CLIENT}.so`)
  try {
    fs.mkdirSync(dir, { recursive: true })
    fs.rmSync(link, { force: true })
    fs.symlinkSync(target, link)
    return dir
  } catch {
    return undefined
  }
}

/** The runtime library is libgtk4-layer-shell.so.0, the plain .so name only comes with the -devel package */
function findLayerShellLib(): string | undefined {
  const found = LAYER_SHELL_LIBS.find((p) => fs.existsSync(p))
  if (found) return found
  for (const ldconfig of ['ldconfig', '/sbin/ldconfig', '/usr/sbin/ldconfig']) {
    try {
      const out = execFileSync(ldconfig, ['-p'], { encoding: 'utf8', timeout: 3000 })
      const line = out.split('\n').find((l) => l.includes('libgtk4-layer-shell.so'))
      const target = line?.split('=>')[1]?.trim()
      if (target && fs.existsSync(target)) return target
    } catch {
    }
  }
  return undefined
}

/** The overlay needs the host's Python, GTK4 and gtk4-layer-shell, so it runs on the host from a copy of the script */
function flatpakOverlayCommand(scriptPath: string, envVars: string[], screen?: string): [string, string[]] {
  const hostScript = hostScriptCopy(scriptPath)
  const linkDir = waylandClientLinkDir()
  const linkLib = `mkdir -p "${linkDir}"; for lib in ${WAYLAND_CLIENT_LIBS.join(' ')}; do [ -e "$lib" ] && ln -sf "$lib" "${linkDir}/${WAYLAND_CLIENT}.so" && export LD_LIBRARY_PATH="${linkDir}\${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" && break; done`
  const findLib = `${linkLib}; for lib in ${LAYER_SHELL_LIBS.join(' ')} $(ldconfig -p 2>/dev/null | sed -n 's/.*libgtk4-layer-shell.so.* => //p'); do [ -e "$lib" ] && export LD_PRELOAD="$lib" && break; done`
  const args = ['--host', ...envVars.map((v) => `--env=${v}`),
    'sh', '-c', `${findLib}; exec python3 "$@"`, 'sh', hostScript]
  if (screen) args.push(screen)
  return ['flatpak-spawn', args]
}

/** Env vars for the overlay; Electron runs under XWayland so the Wayland env must be passed explicitly. */
function buildOverlayEnvVars(layerShellLib: string | undefined): string[] {
  const vars: string[] = []
  const session = sessionEnv()

  const linkDir = isFlatpak() ? undefined : ensureWaylandClientLink()
  // the Flatpak host has its own libraries, and an AppImage's mount must not reach the host's python
  const inherited = hostPythonSpawnEnv()?.LD_LIBRARY_PATH
  const libraryPath = [linkDir, inherited].filter((part): part is string => !!part).join(':')
  if (libraryPath) vars.push(`LD_LIBRARY_PATH=${libraryPath}`)

  if (layerShellLib) vars.push(`LD_PRELOAD=${layerShellLib}`)

  // Force GTK4 onto the Wayland backend (layer-shell does not work under X11)
  vars.push('GDK_BACKEND=wayland')

  const waylandDisplay = getWaylandDisplay()
  if (waylandDisplay) vars.push(`WAYLAND_DISPLAY=${waylandDisplay}`)

  vars.push(`XDG_RUNTIME_DIR=${session.runtimeDir}`)

  if (session.display) vars.push(`DISPLAY=${session.display}`)

  vars.push(`WEM_OVERLAY_AFTER_QUIT=${getDesktopIconsAfterQuit() ? '1' : '0'}`)
  vars.push(`WEM_OVERLAY_RUN=${OVERLAY_RUN}`)

  return vars
}

const EXIT_MISSING_MODULES = 2
const EXIT_NO_LAYER_SHELL = 3
const EXIT_NO_MONITOR = 4
const EXIT_MONITORS_CHANGED = 5
let restartTimer: NodeJS.Timeout | undefined
const STDERR_LINES = 8

let startFailure: { problem: 'missing-modules' | 'failed'; detail: string; command?: string } | null = null

/** Only Plasma's Folder View sits below the engine's surface; other desktops draw their icons above it themselves */
function unsupportedReason(): 'not-kde' | 'not-wayland' | null {
  if (detectDesktopEnv() !== 'kde') return 'not-kde'
  if (!isWaylandSession()) return 'not-wayland'
  return null
}

export function getDesktopIconsStatus(): DesktopIconsStatus {
  const enabled = getDesktopIconsEnabled()
  const unsupported = unsupportedReason()
  if (unsupported) return { enabled, problem: unsupported }
  const command = installDependenciesLine()
  if (!isFlatpak() && !findLayerShellLib()) {
    if (hostIsOpenSuseLeap()) return { enabled, problem: 'unavailable-distro' }
    return { enabled, problem: 'missing-lib', command }
  }
  if (startFailure) return { enabled, problem: startFailure.problem, detail: startFailure.detail, command: startFailure.command ?? command }
  return { enabled }
}

// what a stopped overlay means: a restart for a changed monitor layout, a recorded failure for a real one
function handleOverlayExit(child: ChildProcess, errors: string[], screen: string | undefined, code: number | null, signal: NodeJS.Signals | null): void {
  const mine = overlayProcesses.includes(child)
  overlayProcesses = overlayProcesses.filter((p) => p !== child)
  if (mine && errors.some((line) => line.includes('failed to dlopen libwayland'))) {
    startFailure = { problem: 'failed', detail: errors.join('\n'), command: installDependenciesLine(true) }
    return
  }
  if (!mine || signal || code === 0 || code === null) return
  if (code === EXIT_NO_MONITOR) {
    // one screen can miss while the others stay up, every screen missing used to look like success
    if (overlayProcesses.length === 0) startFailure = { problem: 'failed', detail: errors.join('\n') || `no monitor ${screen ?? ''}`.trim() }
    return
  }
  if (code === EXIT_MONITORS_CHANGED) {
    clearTimeout(restartTimer)
    restartTimer = setTimeout(() => {
      if (overlayWanted()) startDesktopIconsOverlay()
    }, 500)
    return
  }
  const detail = errors.join('\n')
  console.error(`[DesktopIcons] Overlay for ${screen ?? 'default screen'} exited with ${code}: ${detail}`)
  startFailure = { problem: code === EXIT_MISSING_MODULES ? 'missing-modules' : 'failed', detail }
  if (code === EXIT_NO_LAYER_SHELL) startFailure.detail = detail || 'the compositor has no layer-shell'
}

// an AppImage's mount goes away with the app, an overlay left drawing may have to start its script again
function lastingScript(scriptPath: string): string {
  if (!runningAppImage()) return scriptPath
  try {
    return hostScriptCopy(scriptPath)
  } catch (err) {
    console.warn('[DesktopIcons] could not copy the overlay script out of the AppImage:', err)
    return scriptPath
  }
}

function spawnOverlay(scriptPath: string, envVars: string[], screen: string | undefined): void {
  const [command, commandArgs] = isFlatpak()
    ? flatpakOverlayCommand(scriptPath, envVars, screen)
    : ['env', [...envVars, 'python3', lastingScript(scriptPath), ...(screen ? [screen] : [])]]
  // the overlay sees the app go away when its stdin pipe closes
  const child = spawnDetached(command, commandArgs, { stdio: ['pipe', 'ignore', 'pipe'], env: hostPythonSpawnEnv() })
  const errors: string[] = []
  child.stderr?.on('data', (chunk: Buffer) => {
    const lines = chunk.toString('utf8').split('\n').filter(Boolean)
    if (process.env.WEM_OVERLAY_DEBUG === '1') for (const line of lines) console.error(`[DesktopIcons ${screen ?? 'default'}] ${line}`)
    keepNewest(errors, lines, STDERR_LINES)
  })
  child.on('exit', (code, signal) => { handleOverlayExit(child, errors, screen, code, signal) })
  child.unref()
  overlayProcesses.push(child)
}

function startDesktopIconsOverlay(): void {
  const startedAt = Date.now()
  clearTimeout(raiseTimer)
  raiseTimer = undefined
  stopDesktopIconsOverlay()
  startFailure = null

  if (unsupportedReason()) return

  const scriptPath = bundledScript('desktop-icons-overlay.py')
  if (!fs.existsSync(scriptPath)) {
    console.error('[DesktopIcons] Overlay script not found:', scriptPath)
    startFailure = { problem: 'failed', detail: 'script not found' }
    return
  }

  const layerShellLib = isFlatpak() ? undefined : findLayerShellLib()
  if (!isFlatpak() && !layerShellLib) {
    console.error('[DesktopIcons] libgtk4-layer-shell not found')
    return
  }

  const envVars = buildOverlayEnvVars(layerShellLib)
  const screens = getActiveScreens()
  const targets = screens.length > 0 ? screens : [undefined]
  for (const screen of targets) spawnOverlay(scriptPath, envVars, screen)

  console.log(`[DesktopIcons] Spawned ${targets.length} overlay(s) in ${Date.now() - startedAt} ms`)
}

function stopDesktopIconsOverlay(): void {
  for (const child of overlayProcesses) {
    try {
      child.kill('SIGTERM')
    } catch {
    }
  }
  overlayProcesses = []
}

export function setDesktopIconsEnabled(enabled: boolean): void {
  store.set('desktopIconsEnabled', enabled)
  lastRunning = getDesktopIconsEnabled() && getDesktopIconsAuto() && isLweRunning()
  syncRunningPoll()
  if (overlayWanted()) {
    startDesktopIconsOverlay()
  } else {
    startFailure = null
    stopDesktopIconsOverlay()
  }
}

export function getDesktopIconsAuto(): boolean {
  return store.get('desktopIconsAuto', true)
}

export function setDesktopIconsAuto(auto: boolean): void {
  store.set('desktopIconsAuto', auto)
  lastRunning = isLweRunning()
  syncRunningPoll()
  if (overlayWanted()) {
    if (overlayProcesses.length === 0) startDesktopIconsOverlay()
  } else {
    stopDesktopIconsOverlay()
  }
}

export function getDesktopIconsAfterQuit(): boolean {
  return store.get('desktopIconsAfterQuit', true)
}

/** The overlays read it at start (it also decides what they do after a crash of the app), running ones are started again */
export function setDesktopIconsAfterQuit(keep: boolean): void {
  store.set('desktopIconsAfterQuit', keep)
  if (overlayProcesses.length > 0 && overlayWanted()) startDesktopIconsOverlay()
}

/** With the auto mode on the overlay only lives while an engine runs, otherwise it draws the icons over a bare desktop */
function overlayWanted(): boolean {
  if (!getDesktopIconsEnabled()) return false
  return !getDesktopIconsAuto() || isLweRunning()
}

let lastRunning = false
let runningPoll: NodeJS.Timeout | undefined

// an engine this app launched itself is handled by onLweLaunched once its surface is up
const LAUNCH_HOOK_GRACE_MS = 15_000

function syncRunningPoll(): void {
  const needed = getDesktopIconsEnabled() && getDesktopIconsAuto()
  if (needed && !runningPoll) {
    runningPoll = setInterval(pollEngineState, 2000)
    runningPoll.unref()
  } else if (!needed && runningPoll) {
    clearInterval(runningPoll)
    runningPoll = undefined
  }
}

function pollEngineState(): void {
  const running = isLweRunning()
  if (running === lastRunning) return
  lastRunning = running
  if (!running) {
    stopDesktopIconsOverlay()
    return
  }
  const adopted = getRunningInstances().some((i) => Date.now() - i.startedAt > LAUNCH_HOOK_GRACE_MS)
  if (adopted) startDesktopIconsOverlay()
}

// one engine per screen reports its launch about 2 s after it started, the overlays are restarted once for all of them
const RAISE_DEBOUNCE_MS = 800
let raiseTimer: NodeJS.Timeout | undefined
let stopListeningForLaunches: (() => void) | undefined

/** The engine and the overlay share the bottom layer and the later surface is drawn on top, so the overlay has to map after the wallpaper */
function raiseDesktopIconsOverlay(): void {
  clearTimeout(raiseTimer)
  raiseTimer = setTimeout(() => {
    raiseTimer = undefined
    if (overlayWanted()) startDesktopIconsOverlay()
  }, RAISE_DEBOUNCE_MS)
}

export function getDesktopIconsEnabled(): boolean {
  return store.get('desktopIconsEnabled', false)
}

export function initDesktopIcons(): void {
  // an overlay that was on before the option existed keeps drawing without an engine of this app
  if (store.get('desktopIconsAuto') === undefined) store.set('desktopIconsAuto', !getDesktopIconsEnabled())
  stopListeningForLaunches?.()
  stopListeningForLaunches = onLweLaunched(raiseDesktopIconsOverlay)
  lastRunning = isLweRunning()
  syncRunningPoll()
  if (overlayWanted()) {
    startDesktopIconsOverlay()
  }
}

/** With desktopIconsAfterQuit the overlays are left running like the engines, each one stops after the last engine */
export function cleanupDesktopIcons(): void {
  clearInterval(runningPoll)
  runningPoll = undefined
  stopListeningForLaunches?.()
  stopListeningForLaunches = undefined
  clearTimeout(raiseTimer)
  raiseTimer = undefined
  clearTimeout(restartTimer)
  restartTimer = undefined
  if (getDesktopIconsAfterQuit()) overlayProcesses = []
  else stopDesktopIconsOverlay()
}
