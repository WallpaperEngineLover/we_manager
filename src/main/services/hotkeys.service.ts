import { globalShortcut } from 'electron'
import {
  DEFAULT_BINDINGS,
  PLAYBACK_HOTKEYS,
  assignHotkey,
  isPlaylistHotkey,
  playlistHotkey,
  playlistHotkeysOf,
  playlistIdOf,
  type HotkeyAction,
  type HotkeyBindings,
  type HotkeySettings,
  type HotkeyState,
  type PlaybackHotkey,
  type PortalProblem
} from '@shared/hotkeys'
import { IpcChannels } from '@shared/ipc-channels'
import { getHotkeys, setHotkeys } from './config.service'
import { onX11 } from '../utils/ozone'
import { detectDesktopEnv, sessionEnv } from '../utils/platform'
import { continuePlaylist, startPlaylist, stopPlaylist } from './playlist-player.service'
import { getPlaylist, onPlaylistsChanged } from './playlist.service'
import { userCommand, userToggle, userToggleWallpapers } from './playback-control'
import { bindPortalShortcuts, dropShadowingMenuEntry, forgetPortalShortcuts, hyprlandBind } from './portal-shortcuts.service'
import { getMainWindow, sendToRenderer } from '../utils/notifyWindow'
import { t } from '../i18n'

// the window and the system can both report one key press
const ECHO_MS = 300
// a system-wide key held down repeats after the session's delay (500 to 660 ms on X11), then every few dozen
// milliseconds; nothing reports the key going up, so a second press within the delay counts as held too
const REPEAT_DELAY_MS = 700
// wide enough for a slow repeat rate (2 per second)
const REPEAT_MS = 500

let failed: PlaybackHotkey[] = []
let unassigned: PlaybackHotkey[] = []
let askAgain = false
let problem: PortalProblem | null = null
let releasePortal: (() => void) | null = null
let suspended = false
let applied: string | null = ''

// the desktop remembers its own key per id, so a new combination needs a new id
// (and Hyprland splits its config line at a colon)
const shortcutId = (action: PlaybackHotkey, bindings: HotkeyBindings): string => `${action.replace(':', '_')}-${bindings[action]}`
// a playlist can be gone for a while: a PC that follows another one has that one's playlists
const boundPlaybackKeys = (bindings: HotkeyBindings): PlaybackHotkey[] => [
  ...PLAYBACK_HOTKEYS.filter((action) => bindings[action]),
  ...playlistHotkeysOf(bindings).filter((action) => getPlaylist(playlistIdOf(action)))
]

function labelOf(action: PlaybackHotkey): string {
  if (!isPlaylistHotkey(action)) return t(`hotkeys.action.${action}`)
  return t('hotkeys.playPlaylist', { title: getPlaylist(playlistIdOf(action))?.title ?? '' })
}
// X11 grabs the keys itself, a Wayland session lends them through the desktop's portal
const usesPortal = (): boolean => !onX11()
let lastRun: { action: PlaybackHotkey; source: Source; at: number } | null = null
let lastSystem: { action: PlaybackHotkey; at: number; repeating: boolean } | null = null

type Source = 'window' | 'system'

function playPlaylist(id: string): void {
  const playlist = getPlaylist(id)
  if (!playlist || playlist.items.length === 0) return
  if (!continuePlaylist(id)) startPlaylist(id)
}

const RUN: Record<(typeof PLAYBACK_HOTKEYS)[number], () => unknown> = {
  playPause: () => userToggle(),
  next: () => userCommand('next'),
  previous: () => userCommand('previous'),
  stop: () => stopPlaylist(),
  pauseWallpapers: () => userToggleWallpapers()
}

export async function runPlaybackHotkey(action: PlaybackHotkey, source: Source): Promise<void> {
  const now = Date.now()
  if (source === 'system') {
    const since = lastSystem !== null && lastSystem.action === action ? now - lastSystem.at : Infinity
    const held = since < REPEAT_MS || (lastSystem !== null && !lastSystem.repeating && since < REPEAT_DELAY_MS)
    lastSystem = { action, at: now, repeating: held }
    if (held) return
  }
  if (lastRun && lastRun.action === action && lastRun.source !== source && now - lastRun.at < ECHO_MS) return
  lastRun = { action, source, at: now }
  if (isPlaylistHotkey(action)) playPlaylist(playlistIdOf(action))
  else await RUN[action]()
}

function runFromSystem(action: PlaybackHotkey): void {
  runPlaybackHotkey(action, 'system').catch((err: unknown) => { console.warn('[Hotkeys]', action, 'failed:', err) })
}

function register(action: PlaybackHotkey, combo: string): boolean {
  try {
    return globalShortcut.register(combo, () => { runFromSystem(action) })
  } catch (err) {
    console.warn('[Hotkeys] Could not register', combo, err)
    return false
  }
}

function announce(): void {
  if (getMainWindow()) sendToRenderer(IpcChannels.EVENT_HOTKEYS_CHANGED, getHotkeyState())
}

function report(refused: PlaybackHotkey[], reason: PortalProblem | null, keyless: PlaybackHotkey[] = []): void {
  failed = refused
  problem = reason
  unassigned = keyless
  announce()
}

function bindThroughPortal(actions: PlaybackHotkey[], bindings: HotkeyBindings): void {
  const ids = new Map(actions.map((action) => [shortcutId(action, bindings), action]))
  const shortcuts = [...ids].map(([id, action]) => ({ id, description: labelOf(action), combo: bindings[action] }))
  const actionsOf = (list: string[]): PlaybackHotkey[] => [...ids].filter(([id]) => list.includes(id)).map(([, action]) => action)
  releasePortal = bindPortalShortcuts(shortcuts, {
    bound: (bound, keyless) => {
      const done = actionsOf(bound)
      // Hyprland leaves the trigger empty even for a key its config binds, KDE only for one it never got
      report(actions.filter((action) => !done.includes(action)), null, detectDesktopEnv() === 'kde' ? actionsOf(keyless) : [])
    },
    activated: (id) => {
      const action = ids.get(id)
      if (action) runFromSystem(action)
    },
    failed: (reason) => { report(actions, reason) }
  }, askAgain)
  askAgain = false
}

function applySystemHotkeys(retryFailed = true): void {
  // a declined dialog left nothing bound, and binding the same keys again would only bring it back
  if (suspended && problem === 'declined') return
  const { bindings, systemWide } = getHotkeys()
  const wanted = systemWide && !suspended ? boundPlaybackKeys(bindings) : []
  const next = suspended ? null : wanted.map((action) => shortcutId(action, bindings)).join(' ')
  // binding again costs a new helper and can bring up the desktop's dialog
  if (next === applied && (!retryFailed || failed.length === 0 || problem === 'declined')) return
  applied = next

  const portal = usesPortal()
  releasePortal?.()
  releasePortal = null
  if (!portal) globalShortcut.unregisterAll()
  if (suspended) return
  failed = []
  problem = null
  unassigned = []
  // in a Wayland session the X11 grab only gets a key the desktop has not taken itself, KDE keeps the portal's old ones
  if (!portal && wanted.length > 0 && sessionEnv().waylandDisplay) forgetPortalShortcuts()
  if (!portal) failed = wanted.filter((action) => !register(action, bindings[action]))
  else if (wanted.length > 0) bindThroughPortal(wanted, bindings)
}

export function initHotkeys(): void {
  // also with system-wide keys off: an AppImage run left it behind, and a package's entry is hidden by it
  dropShadowingMenuEntry()
  applySystemHotkeys()
  // any edit of a playlist ends up here, only one that came or went matters
  onPlaylistsChanged(() => { applySystemHotkeys(false) })
  // the window can have asked before this, startup waits for other things first
  announce()
}

export function getHotkeyState(): HotkeyState {
  const settings = getHotkeys()
  const portal = usesPortal()
  const desktop = portal ? detectDesktopEnv() : null
  const hyprlandBinds = desktop === 'hyprland' && settings.systemWide
    ? boundPlaybackKeys(settings.bindings).map((action) => hyprlandBind(shortcutId(action, settings.bindings), settings.bindings[action]))
    : []
  return { ...settings, failed, unassigned, problem, portal, padKeys: desktop !== 'kde', hyprlandBinds }
}

function save(change: Partial<HotkeySettings>): HotkeyState {
  setHotkeys({ ...getHotkeys(), ...change })
  applySystemHotkeys()
  return getHotkeyState()
}

export function setHotkey(action: HotkeyAction, combo: string): HotkeyState {
  return save({ bindings: assignHotkey(getHotkeys().bindings, action, combo) })
}

export function forgetPlaylistHotkey(playlistId: string): void {
  const action = playlistHotkey(playlistId)
  if (!getHotkeys().bindings[action]) return
  setHotkey(action, '')
  announce()
}

export function resetHotkeys(): HotkeyState {
  return save({ bindings: DEFAULT_BINDINGS })
}

export function setSystemWideHotkeys(systemWide: boolean): HotkeyState {
  const before = getHotkeys().systemWide
  if (systemWide && !before) askAgain = true
  const state = save({ systemWide })
  // KDE goes on grabbing the keys for nobody, and switching them on again drops them there anyway
  if (before && !systemWide && usesPortal() && detectDesktopEnv() === 'kde') forgetPortalShortcuts(true)
  return state
}

/** While the user records a new key, registered ones would swallow it */
export function suspendHotkeys(value: boolean): HotkeyState {
  if (suspended !== value) {
    suspended = value
    applySystemHotkeys()
  }
  return getHotkeyState()
}
