import { describe, expect, it } from 'vitest'
import { DEFAULT_BINDINGS, HOTKEY_ACTIONS, actionFor, assignHotkey, comboFromKey, comboProblem, isShiftNumpad, isVideoModeKey, normalizeHotkeys, type KeyPress } from './hotkeys'

const press = (key: string, code = '', mods: Partial<KeyPress> = {}): KeyPress => ({
  key,
  code,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...mods
})

describe('comboFromKey', () => {
  it('writes the keys the way Electron accelerators spell them', () => {
    expect(comboFromKey(press('p', 'KeyP', { ctrlKey: true, altKey: true }))).toBe('Ctrl+Alt+P')
    expect(comboFromKey(press('ArrowUp', 'ArrowUp', { ctrlKey: true }))).toBe('Ctrl+Up')
    expect(comboFromKey(press(' ', 'Space', { metaKey: true, shiftKey: true }))).toBe('Shift+Super+Space')
    expect(comboFromKey(press('+', 'BracketRight', { ctrlKey: true }))).toBe('Ctrl+Plus')
    expect(comboFromKey(press('MediaTrackNext', 'MediaTrackNext'))).toBe('MediaNextTrack')
    expect(comboFromKey(press('F2', 'F2'))).toBe('F2')
  })

  it('follows the layout for latin letters and the physical key otherwise', () => {
    expect(comboFromKey(press('z', 'KeyY', { ctrlKey: true }))).toBe('Ctrl+Z')
    expect(comboFromKey(press('з', 'KeyP', { ctrlKey: true }))).toBe('Ctrl+P')
    expect(comboFromKey(press('!', 'Digit1', { ctrlKey: true, shiftKey: true }))).toBe('Ctrl+Shift+1')
    expect(comboFromKey(press(',', 'Comma', { ctrlKey: true }))).toBe('Ctrl+,')
    expect(comboFromKey(press('&', 'Digit1', { ctrlKey: true }))).toBe('Ctrl+1')
  })

  it('keeps punctuation that sits on a letter position of other latin layouts', () => {
    expect(comboFromKey(press(',', 'KeyM', { ctrlKey: true }))).toBe('Ctrl+,')
    expect(comboFromKey(press('.', 'KeyE', { ctrlKey: true }))).toBe('Ctrl+.')
    expect(comboFromKey(press('€', 'KeyE', { ctrlKey: true }))).toBe('Ctrl+E')
  })

  it('tells the number pad from the number row', () => {
    expect(comboFromKey(press('1', 'Numpad1', { ctrlKey: true }))).toBe('Ctrl+num1')
    expect(comboFromKey(press('+', 'NumpadAdd', { ctrlKey: true }))).toBe('Ctrl+numadd')
    expect(comboFromKey(press(',', 'NumpadDecimal', { ctrlKey: true }))).toBe('Ctrl+numdec')
    expect(comboFromKey(press('Enter', 'NumpadEnter', { ctrlKey: true }))).toBe('Ctrl+Enter')
    expect(comboFromKey(press('End', 'Numpad1', { ctrlKey: true }))).toBe('Ctrl+End')
  })

  it('ignores modifiers alone, unknown keys and AltGr typing', () => {
    expect(comboFromKey(press('Control', 'ControlLeft', { ctrlKey: true }))).toBeNull()
    expect(comboFromKey(press('Dead', 'Quote', { ctrlKey: true }))).toBeNull()
    expect(comboFromKey(press('@', 'KeyQ', { ctrlKey: true, altKey: true, getModifierState: (key) => key === 'AltGraph' }))).toBeNull()
  })
})

describe('comboProblem', () => {
  it('wants a modifier for keys that type or move', () => {
    for (const combo of ['P', 'Shift+P', 'Space', 'Up', 'Enter', 'num1']) expect(comboProblem(combo, 'rename')).toBe('needsModifier')
    for (const combo of ['F5', 'Delete', 'MediaPlayPause', 'Super+Space', 'Ctrl+Plus']) expect(comboProblem(combo, 'rename')).toBeNull()
  })

  it('does not let a playback key take a lone editing key from other programs', () => {
    for (const combo of ['Delete', 'Shift+End', 'PageDown', 'Insert', 'Home']) expect(comboProblem(combo, 'stop')).toBe('needsModifier')
    for (const combo of ['F5', 'MediaStop', 'Ctrl+End']) expect(comboProblem(combo, 'stop')).toBeNull()
  })

  it('keeps the keys the app uses itself', () => {
    expect(comboProblem('Ctrl+A', 'create')).toBe('reserved')
  })
})

describe('isShiftNumpad', () => {
  it('finds Shift with a number pad digit or the decimal key, not with the operators', () => {
    for (const combo of ['Shift+num3', 'Ctrl+Shift+num0', 'Shift+numdec']) expect(isShiftNumpad(combo)).toBe(true)
    for (const combo of ['Ctrl+num3', 'Ctrl+Shift+3', 'Ctrl+Shift+PageDown', 'Ctrl+Shift+numadd', 'Ctrl+Shift+nummult']) expect(isShiftNumpad(combo)).toBe(false)
  })
})

describe('isVideoModeKey', () => {
  it('finds Ctrl+Alt with the number pad plus or minus only', () => {
    for (const combo of ['Ctrl+Alt+numadd', 'Ctrl+Alt+numsub', 'Ctrl+Alt+Shift+numadd']) expect(isVideoModeKey(combo)).toBe(true)
    for (const combo of ['Ctrl+Shift+numadd', 'Alt+Shift+numsub', 'Ctrl+Alt+nummult', 'Ctrl+Alt+numdiv', 'Ctrl+Alt+num3', 'Ctrl+Alt+PageDown']) expect(isVideoModeKey(combo)).toBe(false)
  })
})

describe('bindings', () => {
  it('has usable, distinct defaults', () => {
    const combos = Object.values(DEFAULT_BINDINGS).filter(Boolean)
    expect(new Set(combos).size).toBe(combos.length)
    expect(HOTKEY_ACTIONS.filter((action) => DEFAULT_BINDINGS[action] && comboProblem(DEFAULT_BINDINGS[action], action))).toEqual([])
  })

  it('moves a key from its old action', () => {
    const next = assignHotkey(DEFAULT_BINDINGS, 'stop', DEFAULT_BINDINGS.next)
    expect(next.stop).toBe(DEFAULT_BINDINGS.next)
    expect(next.next).toBe('')
    expect(actionFor(next, DEFAULT_BINDINGS.next)).toBe('stop')
  })

  it('refuses unusable keys and finds only the asked actions', () => {
    expect(assignHotkey(DEFAULT_BINDINGS, 'stop', 'P')).toBe(DEFAULT_BINDINGS)
    expect(actionFor(DEFAULT_BINDINGS, 'F2', ['next'])).toBeNull()
  })

  it('reads a saved config, dropping what is broken', () => {
    expect(normalizeHotkeys(undefined)).toEqual({ bindings: DEFAULT_BINDINGS, systemWide: false })
    const { bindings, systemWide } = normalizeHotkeys({ bindings: { next: '', stop: 'P', rename: 7 }, systemWide: true })
    expect(systemWide).toBe(true)
    expect(bindings.next).toBe('')
    expect(bindings.stop).toBe(DEFAULT_BINDINGS.stop)
    expect(bindings.rename).toBe(DEFAULT_BINDINGS.rename)
  })

  it("never lets a default take the user's key", () => {
    const { bindings } = normalizeHotkeys({ bindings: { shuffle: DEFAULT_BINDINGS.playPause } })
    expect(bindings.shuffle).toBe(DEFAULT_BINDINGS.playPause)
    expect(bindings.playPause).toBe('')
  })
})

describe('playlist keys', () => {
  const load = (bindings: Record<string, string>) => normalizeHotkeys({ bindings }).bindings

  it('are kept when usable, and never take a key that is in use', () => {
    const bindings = load({ 'playlist:a': 'Ctrl+Alt+1', 'playlist:b': 'Ctrl+Alt+1', 'playlist:c': 'End', 'playlist:': 'Ctrl+Alt+2', next: 'Ctrl+Alt+3', 'playlist:d': 'Ctrl+Alt+3' })
    expect(Object.keys(bindings).filter((action) => action.startsWith('playlist:'))).toEqual(['playlist:a'])
    expect(actionFor(bindings, 'Ctrl+Alt+1')).toBe('playlist:a')
  })

  it('move between playlists and other actions, and leave nothing behind', () => {
    const first = assignHotkey(DEFAULT_BINDINGS, 'playlist:a', 'Ctrl+Alt+P')
    expect(first).toMatchObject({ 'playlist:a': 'Ctrl+Alt+P', playPause: '' })
    const second = assignHotkey(first, 'playlist:b', 'Ctrl+Alt+P')
    expect(second).not.toHaveProperty('playlist:a')
    expect(assignHotkey(second, 'playlist:b', '')).not.toHaveProperty('playlist:b')
  })
})
