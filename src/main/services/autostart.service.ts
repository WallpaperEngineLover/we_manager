import * as fs from 'fs'
import * as path from 'path'
import { spawnSync } from 'child_process'
import { app } from 'electron'
import { compositorAutostartLine } from '@shared/desktop'
import { detectDesktopEnv, runningAppImage } from '../utils/platform'
import { isFlatpak } from '../utils/flatpak'
import { configHome, execWord } from '../utils/xdg'

const DESKTOP_FILE_NAME = 'we-manager.desktop'

function getAutostartDir(): string {
  // the Flatpak's XDG_CONFIG_HOME is under ~/.var/app, the desktop reads the host's
  return path.join(isFlatpak() ? configHome({}) : configHome(), 'autostart')
}

function getAutostartDesktopPath(): string {
  return path.join(getAutostartDir(), DESKTOP_FILE_NAME)
}

/** Packaged app only, setLoginItemSettings has no Linux support */
export function isAutostartSupported(): boolean {
  return process.platform === 'linux' && app.isPackaged
}

/** The AppImage rather than its mount, `flatpak run` for a Flatpak */
function launchCommand(): string[] {
  if (isFlatpak() && process.env.FLATPAK_ID) return ['flatpak', 'run', process.env.FLATPAK_ID]
  const exe = runningAppImage() ?? app.getPath('exe')
  return needsNoSandbox(exe) ? [exe, '--no-sandbox'] : [exe]
}

function hasSetuidHelper(exe: string): boolean {
  try {
    const st = fs.statSync(path.join(path.dirname(exe), 'chrome-sandbox'))
    return st.uid === 0 && (st.mode & 0o4000) !== 0
  } catch {
    return false
  }
}

let userNamespaces: boolean | undefined

/** The test of the AppImage's AppRun */
function userNamespacesWork(): boolean {
  userNamespaces ??= spawnSync('unshare', ['-Ur', 'true'], { stdio: 'ignore', timeout: 3000 }).status === 0
  return userNamespaces
}

/** As the running app was started, but an entry of an older version can have passed the flag without need. An AppImage's
 *  AppRun adds it itself where user namespaces are refused */
function needsNoSandbox(exe: string): boolean {
  if (runningAppImage() || !app.commandLine.hasSwitch('no-sandbox')) return false
  return process.getuid?.() === 0 || (!hasSetuidHelper(exe) && !userNamespacesWork())
}

function execLineFor(minimized: boolean): string {
  return [...launchCommand(), ...(minimized ? ['--minimized'] : [])].map(execWord).join(' ')
}

export function setAutostartEnabled(enabled: boolean, minimized: boolean): void {
  if (!isAutostartSupported()) return

  const dir = getAutostartDir()
  const filePath = getAutostartDesktopPath()

  if (!enabled) {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath)
    return
  }

  fs.mkdirSync(dir, { recursive: true })

  const execLine = execLineFor(minimized)

  const contents = [
    '[Desktop Entry]',
    'Type=Application',
    'Name=WE Manager',
    `Exec=${execLine}`,
    'Terminal=false',
    'X-GNOME-Autostart-enabled=true',
    ''
  ].join('\n')

  fs.writeFileSync(filePath, contents, 'utf8')
}

export function getCompositorAutostartLine(): string | null {
  if (!isAutostartSupported()) return null
  return compositorAutostartLine(detectDesktopEnv(), launchCommand())
}

export function refreshAutostartExec(minimized: boolean): void {
  if (!isAutostartSupported()) return
  try {
    const contents = fs.readFileSync(getAutostartDesktopPath(), 'utf8')
    const current = /^Exec=(.*)$/m.exec(contents)?.[1]
    if (current !== execLineFor(minimized)) setAutostartEnabled(true, minimized)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') console.error('[Autostart] Failed to refresh entry:', err)
  }
}
