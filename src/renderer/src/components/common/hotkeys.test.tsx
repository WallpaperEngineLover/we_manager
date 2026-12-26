// @vitest-environment jsdom
import type { ReactNode } from 'react'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_BINDINGS, assignHotkey, type HotkeyAction, type HotkeyState } from '@shared/hotkeys'
import type { Playlist } from '@shared/types'
import { useAppEvents } from '../../hooks/useAppEvents'
import { installElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import PlaylistListPanel from '../playlist/PlaylistListPanel'
import HotkeyEditor from './HotkeyEditor'
import PlaybackHotkeys from './PlaybackHotkeys'

const state: HotkeyState = { bindings: DEFAULT_BINDINGS, systemWide: false, failed: [], unassigned: [], problem: null, portal: false, padKeys: true, hyprlandBinds: [] }
const playlists = [{ id: 'a', title: 'First', items: [] }, { id: 'b', title: 'Second', items: [] }] as unknown as Playlist[]
const order = { order: [], move: vi.fn<(id: string) => void>(), sortItems: <T,>(items: T[]) => items }

function fakeApi(hotkeys: Partial<HotkeyState> = {}) {
  let current = { ...state, ...hotkeys }
  return installElectronApi({
    playlist: { getAll: playlists },
    hotkeys: {
      get: () => current,
      set: (action: HotkeyAction, combo: string) => (current = { ...current, bindings: assignHotkey(current.bindings, action, combo) }),
      suspend: () => current
    }
  })
}

function panel(activeId: string | null) {
  const select = vi.fn<(id: string | null) => void>()
  renderWithProviders(
    <PlaylistListPanel playlists={playlists} playlistOrder={order} playbackStates={[]} activePlaylistId={activeId} setActivePlaylistId={select} />
  )
  return select
}

function AppEvents({ children }: { children: ReactNode }) {
  useAppEvents()
  return children
}

const loaded = (fake: ReturnType<typeof fakeApi>) => waitFor(() => { expect(fake.api.hotkeys.get).toHaveBeenCalled() })

describe('playback shortcuts', () => {
  it('sends the bound action and stays out of text fields', async () => {
    const fake = fakeApi()
    renderWithProviders(<><PlaybackHotkeys /><input aria-label="field" /></>)
    await loaded(fake)
    await waitFor(() => {
      fireEvent.keyDown(document.body, { key: 'PageDown', ctrlKey: true, altKey: true })
      expect(fake.api.hotkeys.run).toHaveBeenCalledWith('next')
    })
    fake.api.hotkeys.run.mockClear()
    screen.getByLabelText('field').focus()
    fireEvent.keyDown(screen.getByLabelText('field'), { key: 'PageDown', ctrlKey: true, altKey: true })
    expect(fake.api.hotkeys.run).not.toHaveBeenCalled()
  })
})

describe('a key for one playlist', () => {
  it('is recorded next to its name and then plays it', async () => {
    const fake = fakeApi()
    renderWithProviders(<><HotkeyEditor /><PlaybackHotkeys /></>)
    const second = await screen.findByRole('button', { name: 'Second' })
    fireEvent.click(second)
    fireEvent.keyDown(second, { key: '2', ctrlKey: true, altKey: true })
    expect(fake.api.hotkeys.set).toHaveBeenCalledWith('playlist:b', 'Ctrl+Alt+2')
    await waitFor(() => { expect(second.textContent).toBe('Ctrl+Alt+2') })
    fireEvent.keyDown(document.body, { key: '2', ctrlKey: true, altKey: true })
    expect(fake.api.hotkeys.run).toHaveBeenCalledWith('playlist:b')
  })
})

describe('playlist list shortcuts', () => {
  it('walks the list in both directions and wraps', async () => {
    const fake = fakeApi()
    const select = panel(null)
    await loaded(fake)
    await waitFor(() => {
      fireEvent.keyDown(document.body, { key: 'ArrowUp', ctrlKey: true })
      expect(select).toHaveBeenLastCalledWith('b')
    })
    fireEvent.keyDown(document.body, { key: 'ArrowDown', ctrlKey: true })
    expect(select).toHaveBeenLastCalledWith('a')
  })

  it('renames the selected playlist', async () => {
    const fake = fakeApi()
    panel('b')
    await loaded(fake)
    await waitFor(() => {
      fireEvent.keyDown(document.body, { key: 'F2' })
      expect(screen.getByDisplayValue('Second')).toBeTruthy()
    })
  })

  it('opens the shortcut dialog, where playlist keys are off', async () => {
    const fake = fakeApi()
    const select = panel('a')
    fireEvent.click(screen.getByTitle('Keyboard shortcuts'))
    expect(await screen.findByRole('button', { name: 'Stop playlists' })).toBeTruthy()
    fireEvent.keyDown(document.body, { key: 'ArrowDown', ctrlKey: true })
    expect(select).not.toHaveBeenCalled()
    expect(fake.api.hotkeys.set).not.toHaveBeenCalled()
  })
})

describe('shortcut editor', () => {
  it('keeps recording while focus moves within the editor, and stops when it leaves', async () => {
    const fake = fakeApi()
    renderWithProviders(<><HotkeyEditor /><button type="button">outside</button></>)
    const stop = await screen.findByRole('button', { name: 'Stop playlists' })
    const next = screen.getByRole('button', { name: 'Next wallpaper' })
    stop.focus()
    fireEvent.click(stop)
    act(() => { next.focus() })
    fireEvent.click(next)
    expect(fake.api.hotkeys.suspend.mock.calls).toEqual([[true]])
    act(() => { screen.getByRole('button', { name: 'outside' }).focus() })
    expect(fake.api.hotkeys.suspend).toHaveBeenLastCalledWith(false)
  })

  it('records a new key, naming the action that loses it', async () => {
    const fake = fakeApi()
    renderWithProviders(<HotkeyEditor />)
    const stop = await screen.findByRole('button', { name: 'Stop playlists' })
    fireEvent.click(stop)
    expect(fake.api.hotkeys.suspend).toHaveBeenLastCalledWith(true)
    fireEvent.keyDown(stop, { key: 'x' })
    expect(screen.getByRole('status').textContent).toMatch(/needs Ctrl/)
    fireEvent.keyDown(stop, { key: 'PageDown', ctrlKey: true, altKey: true })
    expect(fake.api.hotkeys.set).toHaveBeenCalledWith('stop', 'Ctrl+Alt+PageDown')
    expect(screen.getByRole('status').textContent).toMatch(/Next wallpaper/)
    await waitFor(() => { expect(stop.textContent).toBe('Ctrl+Alt+PageDown') })
    expect(fake.api.hotkeys.suspend).toHaveBeenLastCalledWith(false)
  })

  it('refuses Shift with a number pad key for playback on X11', async () => {
    const fake = fakeApi()
    renderWithProviders(<HotkeyEditor />)
    const next = await screen.findByRole('button', { name: 'Next wallpaper' })
    await loaded(fake)
    fireEvent.click(next)
    fireEvent.keyDown(next, { key: '3', code: 'Numpad3', ctrlKey: true, shiftKey: true })
    expect(fake.api.hotkeys.set).not.toHaveBeenCalled()
    expect(screen.getByRole('status').textContent).toMatch(/X11 does not support Shift/)
    fireEvent.keyDown(next, { key: '3', code: 'Numpad3', ctrlKey: true })
    expect(fake.api.hotkeys.set).toHaveBeenCalledWith('next', 'Ctrl+num3')
  })

  it('refuses Ctrl+Alt with the number pad plus or minus for playback on X11, not through the portal', async () => {
    const fake = fakeApi()
    renderWithProviders(<HotkeyEditor />)
    const next = await screen.findByRole('button', { name: 'Next wallpaper' })
    await loaded(fake)
    fireEvent.click(next)
    fireEvent.keyDown(next, { key: '+', code: 'NumpadAdd', ctrlKey: true, altKey: true })
    expect(fake.api.hotkeys.set).not.toHaveBeenCalled()
    expect(screen.getByRole('status').textContent).toMatch(/video modes/)
    fireEvent.keyDown(next, { key: '+', code: 'NumpadAdd', ctrlKey: true, shiftKey: true })
    expect(fake.api.hotkeys.set).toHaveBeenCalledWith('next', 'Ctrl+Shift+numadd')
  })

  it('refuses number pad keys for playback where the desktop cannot bind them, playlist keys still take them', async () => {
    const fake = fakeApi({ portal: true, padKeys: false })
    renderWithProviders(<HotkeyEditor />)
    const next = await screen.findByRole('button', { name: 'Next wallpaper' })
    await loaded(fake)
    fireEvent.click(next)
    fireEvent.keyDown(next, { key: '+', code: 'NumpadAdd', ctrlKey: true })
    expect(fake.api.hotkeys.set).not.toHaveBeenCalled()
    expect(screen.getByRole('status').textContent).toMatch(/KDE Plasma/)
    fireEvent.keyDown(next, { key: 'n', code: 'KeyN', ctrlKey: true, altKey: true })
    expect(fake.api.hotkeys.set).toHaveBeenCalledWith('next', 'Ctrl+Alt+N')
  })

  it('takes Shift with a number pad key through the Wayland portal', async () => {
    const fake = fakeApi({ portal: true })
    renderWithProviders(<HotkeyEditor />)
    const next = await screen.findByRole('button', { name: 'Next wallpaper' })
    await loaded(fake)
    fireEvent.click(next)
    fireEvent.keyDown(next, { key: '3', code: 'Numpad3', ctrlKey: true, shiftKey: true })
    expect(fake.api.hotkeys.set).toHaveBeenCalledWith('next', 'Ctrl+Shift+num3')
  })

  it('cancels with Escape and clears with Backspace', async () => {
    const fake = fakeApi()
    renderWithProviders(<HotkeyEditor />)
    const stop = await screen.findByRole('button', { name: 'Stop playlists' })
    fireEvent.click(stop)
    fireEvent.keyDown(stop, { key: 'Escape' })
    expect(fake.api.hotkeys.set).not.toHaveBeenCalled()
    fireEvent.click(stop)
    fireEvent.keyDown(stop, { key: 'Backspace' })
    expect(fake.api.hotkeys.set).toHaveBeenCalledWith('stop', '')
  })

  it('says which keys the system refused', async () => {
    fakeApi({ systemWide: true, failed: ['next'], portal: true })
    renderWithProviders(<HotkeyEditor />)
    expect(await screen.findByText(/Could not be registered/)).toBeTruthy()
    expect(screen.getByText(/On Wayland/)).toBeTruthy()
  })
})

describe('system-wide answers', () => {
  it('says why the desktop did not take the keys', async () => {
    fakeApi({ systemWide: true, portal: true, failed: ['next'], problem: 'noMenuEntry' })
    renderWithProviders(<HotkeyEditor />)
    expect(await screen.findByText(/we-manager\.desktop/)).toBeTruthy()
    expect(screen.queryByText(/Could not be registered/)).toBeNull()
  })

  it('names the keys the desktop took without a key', async () => {
    fakeApi({ systemWide: true, portal: true, unassigned: ['next', 'stop'] })
    renderWithProviders(<HotkeyEditor />)
    expect(await screen.findByText(/no key set for: Next wallpaper, Stop playlists/)).toBeTruthy()
  })

  it('lists the Hyprland config lines to copy', async () => {
    fakeApi({ systemWide: true, portal: true, hyprlandBinds: ['bind = CTRL ALT, Page_Down, global, we-manager:next-Ctrl+Alt+PageDown'] })
    renderWithProviders(<HotkeyEditor />)
    expect(await screen.findByText(/hyprland\.conf/)).toBeTruthy()
    expect(screen.getByText('bind = CTRL ALT, Page_Down, global, we-manager:next-Ctrl+Alt+PageDown')).toBeTruthy()
  })

  it('shows what the main process reports later', async () => {
    const fake = fakeApi({ systemWide: true, portal: true })
    renderWithProviders(<AppEvents><HotkeyEditor /></AppEvents>)
    await screen.findByText(/On Wayland/)
    fake.emit('hotkeysChanged', { ...state, systemWide: true, portal: true, problem: 'declined' })
    expect(await screen.findByText(/not accepted/)).toBeTruthy()
  })
})
