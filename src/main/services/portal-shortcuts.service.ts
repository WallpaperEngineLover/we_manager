import type { ChildProcessWithoutNullStreams } from 'child_process'
import * as fs from 'fs'
import * as path from 'path'
import { createInterface } from 'readline'
import { splitCombo, type PortalProblem } from '@shared/hotkeys'
import { isFlatpak } from '../utils/flatpak'
import { writeFileAtomicSync } from '../utils/fsync'
import { bundledScript, spawnHostPython } from '../utils/hostScript'
import { runningAppImage } from '../utils/platform'
import { applicationDirs, execWord } from '../utils/xdg'

const APP_ID = 'we-manager'
// only an entry with this line is ever removed again, never one the user or an integration tool wrote
const OWN_ENTRY = 'X-WE-Manager-Portal=true'

function menuEntryFiles(env: NodeJS.ProcessEnv): { own: string; others: string[] } {
  const [own, ...rest] = applicationDirs(env).map((dir) => path.join(dir, `${APP_ID}.desktop`))
  return { own, others: rest.filter((file) => path.resolve(file) !== path.resolve(own)) }
}

function readOwnEntry(own: string): string | null {
  try {
    const text = fs.readFileSync(own, 'utf8')
    return text.split('\n').includes(OWN_ENTRY) ? text : null
  } catch {
    return null
  }
}

/** The hidden entry comes first in the search path: once a package brings one of the same name, it would hide that
 * one from the menu */
export function dropShadowingMenuEntry(env: NodeJS.ProcessEnv = process.env): void {
  if (isFlatpak()) return
  const { own, others } = menuEntryFiles(env)
  if (!others.some((file) => fs.existsSync(file)) || readOwnEntry(own) === null) return
  try {
    fs.rmSync(own, { force: true })
  } catch (err) {
    console.warn('[Hotkeys] Could not remove the hidden menu entry:', err)
  }
}

/** The portal knows an app only by its menu entry, which an AppImage does not bring (an integration tool's entry under
 * another name, like Gear Lever's we_manager.desktop, is refused by GNOME): a hidden one is written for it */
export function ensureMenuEntry(env: NodeJS.ProcessEnv = process.env, appImage = runningAppImage()): void {
  dropShadowingMenuEntry(env)
  if (!appImage) return
  const { own, others } = menuEntryFiles(env)
  const lines = ['[Desktop Entry]', 'Type=Application', 'Name=WE Manager', `Exec=${execWord(appImage)} %U`, 'Icon=we-manager', 'NoDisplay=true', OWN_ENTRY, '']
  const entry = lines.join('\n')
  // desktops do not know an entry whose program is gone: ours follows an AppImage that got another name or folder
  const current = readOwnEntry(own)
  const foreign = current === null && fs.existsSync(own)
  if (foreign || current === entry || others.some((file) => fs.existsSync(file))) return
  try {
    fs.mkdirSync(path.dirname(own), { recursive: true })
    writeFileAtomicSync(own, entry)
  } catch (err) {
    console.warn('[Hotkeys] Could not write the menu entry the portal needs:', err)
  }
}

const PROBLEMS: Record<number, PortalProblem> = { 2: 'missingPython', 4: 'noMenuEntry', 5: 'declined', 127: 'missingPython' }

interface PortalShortcut {
  id: string
  description: string
  combo: string
}

export interface PortalEvents {
  bound: (ids: string[], unassigned: string[]) => void
  activated: (id: string) => void
  failed: (problem: PortalProblem) => void
}

const PUNCTUATION_KEYSYMS: Record<string, string> = {
  '!': 'exclam', '"': 'quotedbl', '#': 'numbersign', $: 'dollar', '%': 'percent', '&': 'ampersand', "'": 'apostrophe',
  '(': 'parenleft', ')': 'parenright', '*': 'asterisk', '+': 'plus', ',': 'comma', '-': 'minus', '.': 'period', '/': 'slash',
  ':': 'colon', ';': 'semicolon', '<': 'less', '=': 'equal', '>': 'greater', '?': 'question', '@': 'at', '[': 'bracketleft',
  '\\': 'backslash', ']': 'bracketright', '^': 'asciicircum', _: 'underscore', '`': 'grave', '{': 'braceleft', '|': 'bar',
  '}': 'braceright', '~': 'asciitilde'
}

const KEYSYMS: Record<string, string> = {
  ...PUNCTUATION_KEYSYMS,
  ...Object.fromEntries(Array.from({ length: 10 }, (_, digit) => [`num${digit}`, `KP_${digit}`])),
  numadd: 'KP_Add',
  numsub: 'KP_Subtract',
  nummult: 'KP_Multiply',
  numdiv: 'KP_Divide',
  numdec: 'KP_Decimal',
  Enter: 'Return',
  Backspace: 'BackSpace',
  PageUp: 'Page_Up',
  PageDown: 'Page_Down',
  Space: 'space',
  Plus: 'plus',
  MediaPlayPause: 'XF86AudioPlay',
  MediaNextTrack: 'XF86AudioNext',
  MediaPreviousTrack: 'XF86AudioPrev',
  MediaStop: 'XF86AudioStop'
}

const MODIFIERS: Record<string, string> = { Ctrl: 'CTRL', Alt: 'ALT', Shift: 'SHIFT', Super: 'LOGO' }

export function xdgTrigger(combo: string): string {
  const { modifiers, key } = splitCombo(combo)
  const name = KEYSYMS[key] ?? (/^[A-Z]$/.test(key) ? key.toLowerCase() : key)
  return [...modifiers.map((part) => MODIFIERS[part] ?? part), name].join('+')
}

function portalAppId(): string {
  return isFlatpak() ? (process.env.FLATPAK_ID ?? APP_ID) : APP_ID
}

/** Hyprland registers portal shortcuts but binds a key only for a line like this in its config */
export function hyprlandBind(id: string, combo: string): string {
  const { modifiers, key } = splitCombo(xdgTrigger(combo))
  const mods = modifiers.map((part) => (part === 'LOGO' ? 'SUPER' : part)).join(' ')
  return `bind = ${mods}, ${key}, global, ${portalAppId()}:${id}`
}

function helperArgs(shortcuts: PortalShortcut[], askAgain: boolean): string[] {
  const list = JSON.stringify(shortcuts.map(({ id, description, combo }) => [id, description, xdgTrigger(combo)]))
  if (!isFlatpak()) ensureMenuEntry()
  return askAgain ? [portalAppId(), list, '--ask-again'] : [portalAppId(), list]
}

/** Removes the keys an earlier portal session left with the desktop (KDE keeps grabbing them), once per run unless
 * another one ran since */
let forgotten = false
export function forgetPortalShortcuts(again = false): void {
  if (forgotten && !again) return
  forgotten = true
  try {
    const child = spawnHostPython(bundledScript('portal-shortcuts.py'), ['--forget', portalAppId()], { stdio: 'ignore' })
    child.on('error', () => {})
  } catch {
    // no python: the old keys stay, nothing else depends on it
  }
}

/** askAgain: the user switched the keys on, so the desktop may ask about keys it was refused before */
export function bindPortalShortcuts(shortcuts: PortalShortcut[], events: PortalEvents, askAgain = false): () => void {
  let released = false
  const fail = (problem: PortalProblem): void => {
    if (released) return
    released = true
    events.failed(problem)
  }

  let child: ChildProcessWithoutNullStreams
  try {
    child = spawnHostPython(bundledScript('portal-shortcuts.py'), helperArgs(shortcuts, askAgain), {
      stdio: 'pipe',
      dieWithApp: true
    }) as ChildProcessWithoutNullStreams
  } catch (err) {
    console.warn('[Hotkeys] Could not start the portal helper:', err)
    fail('unavailable')
    return () => {}
  }
  let errors = ''

  createInterface({ input: child.stdout }).on('line', (line) => {
    if (released) return
    try {
      const message = JSON.parse(line) as { bound?: string[]; unassigned?: string[]; activated?: string }
      if (message.bound) events.bound(message.bound, message.unassigned ?? [])
      if (message.activated) events.activated(message.activated)
    } catch {
      console.warn('[Hotkeys] Unexpected output from the portal helper:', line)
    }
  })
  child.stderr.on('data', (chunk: Buffer) => { errors = (errors + chunk.toString('utf8')).slice(-2000) })
  child.stdin.on('error', () => {})
  child.on('error', (err: NodeJS.ErrnoException) => {
    console.warn('[Hotkeys] Could not start the portal helper:', err.message)
    fail(err.code === 'ENOENT' ? 'missingPython' : 'unavailable')
  })
  child.on('close', (code) => {
    if (released) return
    console.warn('[Hotkeys] The portal helper stopped with', code, errors.trim())
    fail(PROBLEMS[code ?? -1] ?? 'unavailable')
  })

  return () => {
    released = true
    child.stdin.end()
    child.kill()
  }
}
