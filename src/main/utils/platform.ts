import fs from 'fs'
import path from 'path'
import { execFileSync, execSync } from 'child_process'
import { parseDesktopEnv, type DesktopEnvironment } from '@shared/desktop'
import { serialQueue } from './concurrency'
import { execFileAsync } from './exec'
import { hostCommand } from './flatpak'
import { COMPOSITOR_VARS } from './compositorVars'
import { runtimeDir } from './xdg'
import { isExecutableFile } from './fsutil'

function hostOutput(commandLine: string, timeout: number): string {
  const [program, ...args] = commandLine.split(' ')
  const [file, fileArgs] = hostCommand(program, args)
  // kscreen-doctor and wlr-randr connect to wayland-0 when the variable is missing (Electron under XWayland)
  const display = isWaylandSession() ? getWaylandDisplay() : undefined
  const env = display ? { ...process.env, WAYLAND_DISPLAY: display } : process.env
  return execFileSync(file, fileArgs, { encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'ignore'], env })
}

function firstAnswer<T>(commands: string[], parse: (output: string) => T | null, timeout: number): T | null {
  for (const command of commands) {
    try {
      const value = parse(hostOutput(command, timeout))
      if (value !== null) return value
    } catch { }
  }
  return null
}

export type DisplayServer = 'wayland' | 'x11' | 'unknown'
export type { DesktopEnvironment }

interface SessionEnv {
  desktopEnv: DesktopEnvironment
  displayServer: DisplayServer
  waylandDisplay: string | undefined
  sessionType: string | undefined
  display: string | undefined
  runtimeDir: string
  compositorVars: string[]
}

/** The session variables as they are set now; the only place that reads them. See getWaylandDisplay for the display that is really in use. */
export function sessionEnv(): SessionEnv {
  const { WAYLAND_DISPLAY, DISPLAY, XDG_SESSION_TYPE, XDG_CURRENT_DESKTOP } = process.env
  const unsupported = process.platform === 'win32' || process.platform === 'darwin'
  return {
    desktopEnv: unsupported ? 'other' : parseDesktopEnv(XDG_CURRENT_DESKTOP, process.env),
    displayServer: unsupported ? 'unknown' : WAYLAND_DISPLAY ? 'wayland' : DISPLAY ? 'x11' : 'unknown',
    waylandDisplay: WAYLAND_DISPLAY || undefined,
    sessionType: XDG_SESSION_TYPE || undefined,
    display: DISPLAY || undefined,
    runtimeDir: runtimeDir(),
    compositorVars: COMPOSITOR_VARS.filter((name) => process.env[name]).map((name) => `${name}=${process.env[name]}`)
  }
}

export function detectDisplayServer(): DisplayServer {
  return sessionEnv().displayServer
}

export function detectDesktopEnv(): DesktopEnvironment {
  return sessionEnv().desktopEnv
}

/** children of an AppImage inherit APPIMAGE and APPDIR too */
export function runningAppImage(): string | undefined {
  const { APPIMAGE, APPDIR } = process.env
  return APPIMAGE && APPDIR && process.execPath.startsWith(APPDIR) ? APPIMAGE : undefined
}

/** Electron often runs under XWayland without WAYLAND_DISPLAY, so the session type counts too. */
export function isWaylandSession(): boolean {
  const { waylandDisplay, sessionType } = sessionEnv()
  return !!waylandDisplay || sessionType === 'wayland'
}

/**
 * WAYLAND_DISPLAY of the user session. Electron often runs under XWayland
 * without it set, so fall back to the session type and loginctl.
 */
export function getWaylandDisplay(): string | undefined {
  const { waylandDisplay, sessionType } = sessionEnv()
  if (waylandDisplay) return waylandDisplay
  if (sessionType === 'wayland') return findWaylandSocket() ?? 'wayland-0'

  try {
    const loginctlType = execSync(
      'loginctl show-session $(loginctl 2>/dev/null | grep $USER | head -1 | awk \'{print $1}\') -p Type --value 2>/dev/null',
      { encoding: 'utf8', timeout: 3000 }
    ).trim()
    if (loginctlType === 'wayland') return findWaylandSocket() ?? 'wayland-0'
  } catch { }

  return undefined
}

// AppRun points LD_LIBRARY_PATH into /tmp/.mount_*, which must not reach host programs
const APPIMAGE_MOUNT = /^\/tmp\/\.mount_[^/]+(\/|$)/

export function isAppImageEntry(entry: string, appDir: string | undefined): boolean {
  if (appDir && (entry === appDir || entry.startsWith(`${appDir}/`))) return true
  return APPIMAGE_MOUNT.test(entry)
}

interface AppImageEnvOptions {
  dropVars: string[]
  /** the lists to clean, by default every variable holding a path */
  pathLists?: string[]
  alsoUnwanted?: (entry: string) => boolean
}

/** env without what the AppImage runtime and AppRun added, which points into the mount */
export function appImageFreeEnv(env: NodeJS.ProcessEnv, { dropVars, pathLists, alsoUnwanted }: AppImageEnvOptions): NodeJS.ProcessEnv {
  const appDir = env.APPDIR
  const dropEmpty = pathLists !== undefined
  const unwanted = (entry: string): boolean =>
    (dropEmpty && entry === '') || isAppImageEntry(entry, appDir) || !!alsoUnwanted?.(entry)
  const clean: NodeJS.ProcessEnv = { ...env }
  for (const name of dropVars) delete clean[name]
  for (const name of pathLists ?? Object.keys(clean).filter((key) => clean[key]?.includes('/'))) {
    const value = clean[name]
    if (value === undefined) continue
    const entries = value.split(':')
    if (!entries.some(unwanted)) continue
    const kept = entries.filter((entry) => !unwanted(entry))
    if (kept.length > 0) clean[name] = kept.join(':')
    else delete clean[name]
  }
  return clean
}

export function waylandSocketName(names: string[]): string | undefined {
  const found = names.filter((name) => /^wayland-\d+$/.test(name))
  if (found.includes('wayland-0')) return 'wayland-0'
  return found.sort((a, b) => Number(a.slice(8)) - Number(b.slice(8)))[0]
}

/** The compositor is not always wayland-0 (a second client of the runtime dir, a relogin, a nested session take it first) */
function findWaylandSocket(): string | undefined {
  const dir = runtimeDir()
  let sockets: string[]
  try {
    sockets = fs.readdirSync(dir).filter((name) => /^wayland-\d+$/.test(name) && fs.statSync(path.join(dir, name)).isSocket())
  } catch {
    return undefined
  }
  if (sockets.length <= 1) return sockets[0]
  const owner = waylandDisplayOf('plasmashell') ?? waylandDisplayOf('kwin_wayland')
  return owner && sockets.includes(owner) ? owner : waylandSocketName(sockets)
}

function waylandDisplayOf(comm: string): string | undefined {
  try {
    for (const pid of fs.readdirSync('/proc').filter((name) => /^\d+$/.test(name))) {
      try {
        if (fs.readFileSync(`/proc/${pid}/comm`, 'utf8').trim() !== comm) continue
        const entry = fs.readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').find((v) => v.startsWith('WAYLAND_DISPLAY='))
        if (entry) return entry.slice('WAYLAND_DISPLAY='.length)
      } catch { }
    }
  } catch { }
  return undefined
}

function parseJson(output: string): unknown {
  try {
    return JSON.parse(output)
  } catch {
    return null
  }
}

function isNamed(v: unknown): v is { name: string; [key: string]: unknown } {
  return typeof v === 'object' && v !== null && typeof (v as { name?: unknown }).name === 'string' && (v as { name: string }).name !== ''
}

/** `hyprctl monitors -j`: an array of monitors, a disabled one has no output to draw on */
export function parseHyprctlMonitors(output: string): string[] {
  const monitors = parseJson(output)
  if (!Array.isArray(monitors)) return []
  return monitors
    .filter(isNamed)
    .filter(m => m.disabled !== true)
    .map(m => m.name)
}

/** `swaymsg -t get_outputs -r`: an array of outputs, inactive ones are switched off */
export function parseSwayOutputs(output: string): string[] {
  const outputs = parseJson(output)
  if (!Array.isArray(outputs)) return []
  return outputs
    .filter(isNamed)
    .filter(o => o.active !== false)
    .map(o => o.name)
}

/** `niri msg --json outputs`: an object keyed by output name, a disabled one has no current mode */
export function parseNiriOutputs(output: string): string[] {
  const outputs = parseJson(output)
  if (!outputs || typeof outputs !== 'object' || Array.isArray(outputs)) return []
  return Object.entries(outputs)
    .filter(([, o]) => (o as { current_mode?: unknown } | null)?.current_mode !== null)
    .map(([name]) => name)
}

const COMPOSITOR_QUERIES: { marker: string; command: string; parse: (output: string) => string[] }[] = [
  { marker: 'HYPRLAND_INSTANCE_SIGNATURE', command: 'hyprctl monitors -j', parse: parseHyprctlMonitors },
  { marker: 'SWAYSOCK', command: 'swaymsg -t get_outputs -r', parse: parseSwayOutputs },
  { marker: 'NIRI_SOCKET', command: 'niri msg --json outputs', parse: parseNiriOutputs }
]

/** Outputs that show another output's picture; kscreen-doctor -j gives them a nonzero replicationSource (an output id) */
export function parseKscreenMirrors(json: string): string[] {
  try {
    const outputs = (JSON.parse(json) as { outputs?: { name?: string; replicationSource?: number }[] }).outputs ?? []
    return outputs.filter((o) => o.name && o.replicationSource).map((o) => o.name as string)
  } catch {
    return []
  }
}

export function getMirroredScreens(): string[] {
  if (process.platform !== 'linux' || !isWaylandSession() || detectDesktopEnv() !== 'kde') return []
  try {
    return parseKscreenMirrors(hostOutput('kscreen-doctor -j', 5000))
  } catch {
    return []
  }
}

/** Output names from the unindented lines of `wlr-randr`, a switched off one has `Enabled: no` below its name */
export function parseWlrRandr(output: string): string[] {
  return output
    .split(/\n(?=\S)/)
    .filter((block) => /^[A-Za-z]/.test(block) && !/^\s+Enabled: no\b/m.test(block))
    .map((block) => block.split(/\s+/)[0])
}

/**
 * Output names from the `Output: <id> <name>` lines of `kscreen-doctor --outputs`. `enabled` or `disabled` follows at once
 * (Plasma 5) or after a uuid; further down HDR and others can be `disabled` too
 */
export function parseKscreenOutputs(output: string): string[] {
  const clean = output.replace(/\x1b\[[0-9;]*m/g, '')
  return clean
    .split('Output:')
    .slice(1)
    .map((block) => block.trim().split(/\s+/))
    .filter(([id, name, ...rest]) => /^\d+$/.test(id) && name && !rest.slice(0, 2).includes('disabled'))
    .map(([, name]) => name)
}

/**
 * gdbus prints Mutter's monitors as ('connector', 'vendor', 'product', 'serial') tuples: all of them first, each in a
 * tuple of its own, then in lists the ones that show something
 */
export function parseMutterConnectors(output: string): string[] {
  const monitors = [...output.matchAll(/(\(?)\('([^']+)',\s*'[^']*',\s*'[^']*',\s*'[^']*'\)/g)]
  const showing = monitors.filter(([, own]) => !own)
  return [...new Set((showing.length > 0 ? showing : monitors).map((m) => m[2]))]
}

/** The names of the `NAME connected ...` lines of xrandr, without a geometry the output is switched off */
export function parseXrandrConnected(output: string): string[] {
  const connected = output.split('\n').filter((line) => /\S connected/i.test(line))
  const showing = connected.filter((line) => /\d+x\d+\+\d+\+\d+/.test(line))
  return (showing.length > 0 ? showing : connected).map((line) => line.split(/\s+/)[0])
}

const MUTTER_STATE_COMMAND =
  'gdbus call --session --dest org.gnome.Mutter.DisplayConfig --object-path /org/gnome/Mutter/DisplayConfig --method org.gnome.Mutter.DisplayConfig.GetCurrentState'

function screensFrom(command: string, parse: (output: string) => string[]): string[] {
  try {
    return parse(hostOutput(command, 5000))
  } catch {
    return []
  }
}

function waylandScreens(): string[] {
  for (const { marker, command, parse } of COMPOSITOR_QUERIES) {
    if (!process.env[marker]) continue
    const screens = screensFrom(command, parse)
    if (screens.length > 0) return screens
  }
  for (const [command, parse] of [
    ['wlr-randr', parseWlrRandr],
    ['kscreen-doctor --outputs', parseKscreenOutputs],
    [MUTTER_STATE_COMMAND, parseMutterConnectors]
  ] as const) {
    const screens = screensFrom(command, parse)
    if (screens.length > 0) return screens
  }
  return []
}

export function getConnectedScreens(): string[] {
  if (process.platform !== 'linux') return []

  // On Wayland, we MUST use native Wayland output names (not xrandr/XWayland names)
  if (isWaylandSession()) {
    const screens = waylandScreens()
    if (screens.length > 0) return screens
  }
  return screensFrom('xrandr --query', parseXrandrConnected)
}

export function parseXrandrGeometries(output: string): Map<string, string> {
  const geometries = new Map<string, string>()
  for (const line of output.split('\n')) {
    const m = line.match(/^(\S+) connected (?:primary )?(\d+)x(\d+)\+(\d+)\+(\d+)/)
    if (m) geometries.set(m[1], `${m[4]}x${m[5]}x${m[2]}x${m[3]}`)
  }
  return geometries
}

export function getScreenGeometry(screen?: string): string | null {
  try {
    const output = hostOutput('xrandr --query', 5000)
    const geometries = parseXrandrGeometries(output)
    return (screen && geometries.get(screen)) || geometries.values().next().value || null
  } catch {
    return null
  }
}

/** Answer of a NameHasOwner call, from busctl (`b true`) or gdbus (`(true,)`), null when it is neither */
export function parseNameHasOwner(output: string): boolean | null {
  const m = output.trim().match(/^(?:b\s+|\(\s*)(true|false)\b/)
  return m ? m[1] === 'true' : null
}

const NAME_HAS_OWNER_COMMANDS = [
  'busctl --user call org.freedesktop.DBus /org/freedesktop/DBus org.freedesktop.DBus NameHasOwner s org.kde.StatusNotifierWatcher',
  'gdbus call --session --dest org.freedesktop.DBus --object-path /org/freedesktop/DBus --method org.freedesktop.DBus.NameHasOwner org.kde.StatusNotifierWatcher'
]

const TRAY_HOST_CACHE_MS = 15_000
let trayHostCache: { value: boolean; at: number } | null = null

/**
 * Whether something on the session bus can show a StatusNotifier icon. Without one a window hidden
 * to the tray has no way back. Assumes yes when neither busctl nor gdbus can tell.
 */
export function hasStatusNotifierHost(maxAgeMs = TRAY_HOST_CACHE_MS): boolean {
  if (process.platform !== 'linux') return true
  if (trayHostCache && Date.now() - trayHostCache.at < maxAgeMs) return trayHostCache.value

  const value = firstAnswer(NAME_HAS_OWNER_COMMANDS, parseNameHasOwner, 2000) ?? true
  trayHostCache = { value, at: Date.now() }
  return value
}

/** Answer of the portal's color-scheme setting, from busctl (`v v u 1`) or gdbus (`(<<uint32 1>>,)`): 1 prefers dark */
export function parseColorScheme(output: string): boolean | null {
  const m = output.match(/\bu(?:int32)?\s+(\d+)/)
  return m ? m[1] === '1' : null
}

const COLOR_SCHEME_COMMANDS = [
  'busctl --user call org.freedesktop.portal.Desktop /org/freedesktop/portal/desktop org.freedesktop.portal.Settings Read ss org.freedesktop.appearance color-scheme',
  'gdbus call --session --dest org.freedesktop.portal.Desktop --object-path /org/freedesktop/portal/desktop --method org.freedesktop.portal.Settings.Read org.freedesktop.appearance color-scheme'
]

const COLOR_SCHEME_TIMEOUT_MS = 1000
const COLOR_SCHEME_REFRESH_MS = 15_000
// longer than the minute between two looks of a day / night playlist, so that only a cold start asks synchronously
const COLOR_SCHEME_CACHE_MS = 90_000
let colorSchemeCache: { value: boolean | null; at: number } | null = null

function keepColorScheme(answer: boolean | null): boolean | null {
  // a portal that is slow for once has not changed the theme
  const value = answer ?? colorSchemeCache?.value ?? null
  colorSchemeCache = { value, at: Date.now() }
  return value
}

/** The desktop's own dark preference, which nativeTheme hides behind the theme picked for the app. Null until something answers */
export function desktopPrefersDark(): boolean | null {
  if (process.platform !== 'linux') return null
  if (colorSchemeCache && Date.now() - colorSchemeCache.at < COLOR_SCHEME_CACHE_MS) return colorSchemeCache.value
  return keepColorScheme(firstAnswer(COLOR_SCHEME_COMMANDS, parseColorScheme, COLOR_SCHEME_TIMEOUT_MS))
}

async function askColorScheme(): Promise<boolean | null> {
  for (const command of COLOR_SCHEME_COMMANDS) {
    const [program, ...args] = command.split(' ')
    try {
      const { stdout } = await execFileAsync(...hostCommand(program, args), { timeout: COLOR_SCHEME_TIMEOUT_MS })
      const value = parseColorScheme(stdout)
      if (value !== null) return value
    } catch { }
  }
  return null
}

const inThemeQueue = serialQueue()

/** Asks for the dark preference without blocking, desktopPrefersDark() has the answer afterwards */
export function refreshDesktopTheme(maxAgeMs = COLOR_SCHEME_REFRESH_MS): Promise<void> {
  return inThemeQueue(async () => {
    if (process.platform !== 'linux') return
    if (colorSchemeCache && Date.now() - colorSchemeCache.at < maxAgeMs) return
    keepColorScheme(await askColorScheme())
  })
}

export function findCommand(cmd: string): string | undefined {
  if (process.platform === 'win32') {
    try {
      return execSync(`where ${cmd}`, { encoding: 'utf8' }).trim()
    } catch {
      return undefined
    }
  }
  // a PATH search of our own: minimal systems (openSUSE) ship without which(1)
  const dirs = [...(process.env.PATH ?? '').split(':'), '/usr/local/sbin', '/usr/sbin', '/sbin'].filter(Boolean)
  return dirs.map((dir) => path.join(dir, cmd)).find(isExecutableFile)
}

export const isCommandAvailable = (cmd: string): boolean => !!findCommand(cmd)
