export const PLAYBACK_HOTKEYS = ['playPause', 'next', 'previous', 'stop', 'pauseWallpapers'] as const
export const VIEW_HOTKEYS = ['playSelected', 'selectPrevious', 'selectNext', 'create', 'rename', 'delete', 'addWallpapers', 'shuffle'] as const

export type PlaylistHotkey = `playlist:${string}`
type FixedPlaybackHotkey = (typeof PLAYBACK_HOTKEYS)[number]
export type PlaybackHotkey = FixedPlaybackHotkey | PlaylistHotkey
type ViewHotkey = (typeof VIEW_HOTKEYS)[number]
export type HotkeyAction = PlaybackHotkey | ViewHotkey

export type HotkeyBindings = Record<HotkeyAction, string>

export interface HotkeySettings {
  bindings: HotkeyBindings
  systemWide: boolean
}

export type PortalProblem = 'missingPython' | 'noMenuEntry' | 'declined' | 'unavailable'

export interface HotkeyState extends HotkeySettings {
  failed: PlaybackHotkey[]
  /** bound by the desktop without a key (a cancelled dialog on KDE) */
  unassigned: PlaybackHotkey[]
  problem: PortalProblem | null
  portal: boolean
  /** false where system-wide number pad keys never fire (KDE's portal stores them as main keyboard keys) */
  padKeys: boolean
  /** Hyprland binds a portal shortcut only for a config line: these, one per playback key */
  hyprlandBinds: string[]
}

export const HOTKEY_ACTIONS: readonly Exclude<HotkeyAction, PlaylistHotkey>[] = [...PLAYBACK_HOTKEYS, ...VIEW_HOTKEYS]

export const DEFAULT_BINDINGS: HotkeyBindings = {
  playPause: 'Ctrl+Alt+P',
  next: 'Ctrl+Alt+PageDown',
  previous: 'Ctrl+Alt+PageUp',
  stop: 'Ctrl+Alt+End',
  // none on purpose: a new system-wide key would bring up the desktop's dialog for everyone who uses them
  pauseWallpapers: '',
  playSelected: 'Ctrl+Enter',
  selectPrevious: 'Ctrl+Up',
  selectNext: 'Ctrl+Down',
  create: 'Ctrl+N',
  rename: 'F2',
  delete: 'Ctrl+Delete',
  addWallpapers: 'Ctrl+Shift+A',
  shuffle: 'Ctrl+Shift+S'
}

const PLAYLIST = 'playlist:'

export const playlistHotkey = (playlistId: string): PlaylistHotkey => `${PLAYLIST}${playlistId}`

export const isPlaylistHotkey = (action: string): action is PlaylistHotkey => action.startsWith(PLAYLIST) && action.length > PLAYLIST.length

export const playlistIdOf = (action: PlaylistHotkey): string => action.slice(PLAYLIST.length)

export const playlistHotkeysOf = (bindings: HotkeyBindings): PlaylistHotkey[] => Object.keys(bindings).filter(isPlaylistHotkey)

const RESERVED = new Set(['Ctrl+A', 'Ctrl+C', 'Ctrl+V', 'Ctrl+X'])

const NAMED_KEYS: Record<string, string> = {
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  ' ': 'Space',
  '+': 'Plus',
  Enter: 'Enter',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  MediaPlayPause: 'MediaPlayPause',
  MediaTrackNext: 'MediaNextTrack',
  MediaTrackPrevious: 'MediaPreviousTrack',
  MediaStop: 'MediaStop'
}

const FUNCTION_KEY = /^F([1-9]|1\d|2[0-4])$/
const MEDIA_KEY = /^Media\w+$/
const NAVIGATION_KEY = /^(Insert|Delete|Home|End|PageUp|PageDown)$/

const NUMPAD_OPERATORS: Record<string, string> = { '+': 'numadd', '-': 'numsub', '*': 'nummult', '/': 'numdiv', '.': 'numdec', ',': 'numdec' }

export interface KeyPress {
  key: string
  code: string
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
  metaKey: boolean
  getModifierState?: (key: string) => boolean
}

// with Num Lock off the pad sends Home, End and so on, which have no numpad name
function numpadName({ key, code }: KeyPress): string | null {
  if (!code.startsWith('Numpad')) return null
  if (/^\d$/.test(key)) return `num${key}`
  return NUMPAD_OPERATORS[key] ?? null
}

function keyName(press: KeyPress): string | null {
  const { key, code } = press
  const numpad = numpadName(press)
  if (numpad) return numpad
  if (Object.hasOwn(NAMED_KEYS, key)) return NAMED_KEYS[key]
  if (FUNCTION_KEY.test(key)) return key
  if (/^[a-z0-9]$/i.test(key)) return key.toUpperCase()
  // Shift+digit, and number rows that type symbols without Shift
  const digit = /^Digit(\d)$/.exec(code)
  if (digit) return digit[1]
  if (/^[!-~]$/.test(key)) return key
  // other scripts: name the physical key
  return /^Key([A-Z])$/.exec(code)?.[1] ?? null
}

export function comboFromKey(press: KeyPress): string | null {
  if (press.getModifierState?.('AltGraph')) return null
  const name = keyName(press)
  if (!name) return null
  const modifiers = [press.ctrlKey && 'Ctrl', press.altKey && 'Alt', press.shiftKey && 'Shift', press.metaKey && 'Super']
  return [...modifiers.filter(Boolean), name].join('+')
}

export function splitCombo(combo: string): { modifiers: string[]; key: string } {
  const modifiers = combo.split('+')
  const key = modifiers.pop() ?? ''
  return { modifiers, key }
}

// X11 turns the pad's digits and decimal key into PageDown, End and so on while Shift is down, so a grabbed
// Shift+num3 never matches; the operators (numadd ...) are not affected
export function isNumpad(combo: string): boolean {
  return /^num(\d|add|sub|mult|div|dec)$/.test(splitCombo(combo).key)
}

export function isShiftNumpad(combo: string): boolean {
  const { modifiers, key } = splitCombo(combo)
  return modifiers.includes('Shift') && /^num(\d|dec)$/.test(key)
}

// the keymap makes Ctrl+Alt with the pad's plus and minus the X server's video mode keys (XF86Next_VMode), a grab of
// them never fires (seen on Xorg with XFCE and on KDE's XWayland)
export function isVideoModeKey(combo: string): boolean {
  const { modifiers, key } = splitCombo(combo)
  return modifiers.includes('Ctrl') && modifiers.includes('Alt') && /^num(add|sub)$/.test(key)
}

export type SystemKeyProblem = 'x11ShiftNumpad' | 'x11VideoMode' | 'kdeNumpad'

/** Keys a system-wide playback binding can not get here: X11's grab (no portal) and KDE's portal (no pad keys) */
export function systemKeyProblem(combo: string, { portal, padKeys }: { portal: boolean; padKeys: boolean }): SystemKeyProblem | null {
  if (!portal && isShiftNumpad(combo)) return 'x11ShiftNumpad'
  if (!portal && isVideoModeKey(combo)) return 'x11VideoMode'
  if (!padKeys && isNumpad(combo)) return 'kdeNumpad'
  return null
}

export function comboProblem(combo: string, action: HotkeyAction): 'needsModifier' | 'reserved' | null {
  if (RESERVED.has(combo)) return 'reserved'
  const { modifiers, key } = splitCombo(combo)
  const modified = modifiers.some((part) => part === 'Ctrl' || part === 'Alt' || part === 'Super')
  // a playback key can be taken system-wide, where a lone Delete or End would be lost to every program
  const alone = FUNCTION_KEY.test(key) || MEDIA_KEY.test(key) || (!isPlaybackHotkey(action) && NAVIGATION_KEY.test(key))
  return modified || alone ? null : 'needsModifier'
}

const usable = (action: HotkeyAction, value: unknown): value is string =>
  typeof value === 'string' && (value === '' || comboProblem(value, action) === null)

export function normalizeHotkeys(value: unknown): HotkeySettings {
  const saved = (value ?? {}) as { bindings?: Partial<Record<string, unknown>>; systemWide?: unknown }
  const bindings = {} as HotkeyBindings
  const taken = new Set<string>()
  const claim = (action: HotkeyAction, combo: string): void => {
    bindings[action] = taken.has(combo) ? '' : combo
    if (combo) taken.add(combo)
  }

  // the user's own keys first, so a default added later cannot take one of them
  const unset: HotkeyAction[] = []
  for (const action of HOTKEY_ACTIONS) {
    const combo = saved.bindings?.[action]
    if (usable(action, combo)) claim(action, combo)
    else unset.push(action)
  }
  for (const action of Object.keys(saved.bindings ?? {}).filter(isPlaylistHotkey)) {
    const combo = saved.bindings?.[action]
    if (combo && usable(action, combo) && !taken.has(combo)) claim(action, combo)
  }
  for (const action of unset) claim(action, DEFAULT_BINDINGS[action])

  return { bindings, systemWide: saved.systemWide === true }
}

export function actionFor(bindings: HotkeyBindings, combo: string, actions: readonly HotkeyAction[] = Object.keys(bindings) as HotkeyAction[]): HotkeyAction | null {
  return actions.find((action) => bindings[action] === combo) ?? null
}

export function assignHotkey(bindings: HotkeyBindings, action: HotkeyAction, combo: string): HotkeyBindings {
  if (!usable(action, combo)) return bindings
  const next = { ...bindings }
  const owner = combo ? actionFor(bindings, combo) : null
  const set = (target: HotkeyAction, value: string): void => {
    if (value === '' && isPlaylistHotkey(target)) delete next[target]
    else next[target] = value
  }
  if (owner) set(owner, '')
  set(action, combo)
  return next
}

export const isPlaybackHotkey = (action: string): action is PlaybackHotkey =>
  isPlaylistHotkey(action) || (PLAYBACK_HOTKEYS as readonly string[]).includes(action)
