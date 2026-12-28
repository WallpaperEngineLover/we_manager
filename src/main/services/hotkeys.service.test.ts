import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_BINDINGS, normalizeHotkeys, type HotkeySettings } from '@shared/hotkeys'
import type { PortalEvents } from './portal-shortcuts.service'

const h = vi.hoisted(() => ({
  registered: new Map<string, () => void>(),
  refused: new Set<string>(),
  saved: null as unknown,
  x11: true,
  desktop: 'gnome',
  portal: [] as { shortcuts: { id: string; description: string; combo: string }[]; events: PortalEvents; released: boolean; askAgain: boolean }[],
  told: 0,
  forgot: 0,
  wayland: false,
  player: {
    nextItem: vi.fn<() => Promise<never[]>>(async () => []),
    previousItem: vi.fn<() => Promise<never[]>>(async () => []),
    pausePlaylist: vi.fn<() => void>(),
    resumePlaylist: vi.fn<() => void>(),
    getPlaybackStates: () => [],
    togglePlayback: vi.fn<() => void>(),
    stopPlaylist: vi.fn<() => void>(),
    startPlaylist: vi.fn<(id: string) => void>(),
    continuePlaylist: vi.fn<(id: string) => boolean>(() => false)
  },
  playlists: new Map<string, string>(),
  playlistsChanged: [] as (() => void)[],
  wallpapersPaused: false,
  setWallpapersPaused: vi.fn<(paused: boolean) => void>()
}))

vi.mock('electron', () => ({
  globalShortcut: {
    register: (combo: string, run: () => void) => {
      if (h.refused.has(combo)) return false
      h.registered.set(combo, run)
      return true
    },
    unregisterAll: () => { h.registered.clear() }
  }
}))
vi.mock('./config.service', () => ({
  getHotkeys: () => normalizeHotkeys(h.saved),
  setHotkeys: (settings: HotkeySettings) => { h.saved = settings }
}))
vi.mock('../utils/ozone', () => ({ onX11: () => h.x11 }))
vi.mock('./portal-shortcuts.service', () => ({
  hyprlandBind: (id: string) => `bind ${id}`,
  bindPortalShortcuts: (shortcuts: (typeof h.portal)[number]['shortcuts'], events: PortalEvents, askAgain = false) => {
    const session = { shortcuts, events, released: false, askAgain }
    h.portal.push(session)
    return () => { session.released = true }
  },
  forgetPortalShortcuts: () => { h.forgot++ },
  dropShadowingMenuEntry: () => {}
}))
vi.mock('../utils/platform', () => ({
  sessionEnv: () => ({ waylandDisplay: h.wayland ? 'wayland-0' : undefined }),
  detectDesktopEnv: () => h.desktop
}))
vi.mock('../utils/notifyWindow', () => ({ getMainWindow: () => ({}), sendToRenderer: () => { h.told++ } }))
vi.mock('../i18n', () => ({ t: (key: string) => key }))
vi.mock('./playlist-player.service', () => h.player)
vi.mock('./playlist.service', () => ({
  getPlaylist: (id: string) => (h.playlists.has(id) ? { id, title: h.playlists.get(id), items: [{ wallpaperId: '1' }] } : null),
  onPlaylistsChanged: (cb: () => void) => { h.playlistsChanged.push(cb) }
}))
vi.mock('./playlist-pause.service', () => ({ areWallpapersPaused: () => h.wallpapersPaused, setWallpapersPaused: h.setWallpapersPaused }))

let service: typeof import('./hotkeys.service')

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  h.registered.clear()
  h.refused.clear()
  h.saved = null
  h.x11 = true
  h.desktop = 'gnome'
  h.portal = []
  h.playlists.clear()
  h.playlistsChanged = []
  h.wallpapersPaused = false
  h.told = 0
  h.forgot = 0
  h.wayland = false
  service = await import('./hotkeys.service')
})

describe('system-wide registration', () => {
  it('registers nothing until switched on, then only the playback keys', () => {
    service.initHotkeys()
    expect(h.registered.size).toBe(0)
    service.setSystemWideHotkeys(true)
    expect([...h.registered.keys()]).toEqual([DEFAULT_BINDINGS.playPause, DEFAULT_BINDINGS.next, DEFAULT_BINDINGS.previous, DEFAULT_BINDINGS.stop])
    service.setSystemWideHotkeys(false)
    expect(h.registered.size).toBe(0)
  })

  it('reports what the system refused and follows changed keys', () => {
    h.refused.add(DEFAULT_BINDINGS.next)
    expect(service.setSystemWideHotkeys(true).failed).toEqual(['next'])
    const state = service.setHotkey('next', 'Ctrl+Alt+N')
    expect(state.failed).toEqual([])
    expect(h.registered.has('Ctrl+Alt+N')).toBe(true)
    service.setHotkey('next', '')
    expect(h.registered.size).toBe(3)
    expect(service.setHotkey('next', DEFAULT_BINDINGS.next).bindings.next).toBe(DEFAULT_BINDINGS.next)
  })

  it('lets go of the keys while a new one is recorded', () => {
    service.setSystemWideHotkeys(true)
    service.suspendHotkeys(true)
    expect(h.registered.size).toBe(0)
    service.setHotkey('stop', 'F9')
    expect(h.registered.size).toBe(0)
    service.suspendHotkeys(false)
    expect(h.registered.has('F9')).toBe(true)
  })

  it('tells the window what was refused at startup', () => {
    h.saved = { systemWide: true }
    h.refused.add(DEFAULT_BINDINGS.next)
    service.initHotkeys()
    expect(h.told).toBe(1)
    expect(service.getHotkeyState().failed).toEqual(['next'])
  })

  it('restores every default', () => {
    service.setHotkey('stop', 'F9')
    expect(service.resetHotkeys().bindings).toEqual(DEFAULT_BINDINGS)
  })
})

describe('XWayland', () => {
  it('drops the keys an earlier portal session left with the desktop before grabbing them', () => {
    h.wayland = true
    service.setSystemWideHotkeys(true)
    expect(h.forgot).toBe(1)
    expect(h.registered.has(DEFAULT_BINDINGS.next)).toBe(true)
  })

  it('leaves the desktop alone on a plain X11 session', () => {
    service.setSystemWideHotkeys(true)
    expect(h.forgot).toBe(0)
  })
})

describe('playback actions', () => {
  it('toggles playback', async () => {
    await service.runPlaybackHotkey('playPause', 'window')
    expect(h.player.togglePlayback).toHaveBeenCalledOnce()
  })

  it('runs a press reported by both the window and the system once', async () => {
    service.setSystemWideHotkeys(true)
    h.registered.get(DEFAULT_BINDINGS.next)!()
    await service.runPlaybackHotkey('next', 'window')
    expect(h.player.nextItem).toHaveBeenCalledOnce()
    await service.runPlaybackHotkey('previous', 'window')
    await service.runPlaybackHotkey('stop', 'window')
    expect(h.player.previousItem).toHaveBeenCalledOnce()
    expect(h.player.stopPlaylist).toHaveBeenCalledOnce()
  })

  it('runs a held system-wide key once, a later press again', async () => {
    vi.useFakeTimers()
    try {
      // XFCE's auto-repeat: the first repeat 500 ms after the press, then every 50 ms
      await service.runPlaybackHotkey('next', 'system')
      vi.advanceTimersByTime(500)
      for (let i = 0; i < 20; i++) {
        await service.runPlaybackHotkey('next', 'system')
        vi.advanceTimersByTime(50)
      }
      expect(h.player.nextItem).toHaveBeenCalledOnce()
      vi.advanceTimersByTime(1000)
      await service.runPlaybackHotkey('next', 'system')
      expect(h.player.nextItem).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('runs a key held with a slow repeat rate once', async () => {
    vi.useFakeTimers()
    try {
      await service.runPlaybackHotkey('next', 'system')
      vi.advanceTimersByTime(600)
      for (let i = 0; i < 6; i++) {
        await service.runPlaybackHotkey('next', 'system')
        vi.advanceTimersByTime(450)
      }
      expect(h.player.nextItem).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('wayland', () => {
  beforeEach(() => { h.x11 = false })

  it('binds through the portal, naming each shortcut after its action and keys', () => {
    service.setHotkey('stop', '')
    expect(service.setSystemWideHotkeys(true).portal).toBe(true)
    expect(h.registered.size).toBe(0)
    expect(h.portal).toHaveLength(1)
    expect(h.portal[0].shortcuts.map((s) => s.id)).toEqual(['playPause-Ctrl+Alt+P', 'next-Ctrl+Alt+PageDown', 'previous-Ctrl+Alt+PageUp'])
    expect(h.portal[0].shortcuts[1]).toMatchObject({ description: 'hotkeys.action.next', combo: 'Ctrl+Alt+PageDown' })
  })

  it('runs activations and passes on what the desktop answered', async () => {
    h.desktop = 'kde'
    service.setSystemWideHotkeys(true)
    const { events } = h.portal[0]
    events.activated('next-Ctrl+Alt+PageDown')
    events.activated('gone')
    expect(h.player.nextItem).toHaveBeenCalledOnce()
    events.bound(['playPause-Ctrl+Alt+P', 'next-Ctrl+Alt+PageDown'], ['next-Ctrl+Alt+PageDown'])
    expect(service.getHotkeyState()).toMatchObject({ failed: ['previous', 'stop'], unassigned: ['next'], problem: null })
    events.failed('noMenuEntry')
    expect(service.getHotkeyState()).toMatchObject({ failed: ['playPause', 'next', 'previous', 'stop'], problem: 'noMenuEntry' })
    expect(h.told).toBe(2)
  })

  it('lets go while recording, binds the new keys afterwards and stops when switched off', () => {
    service.setSystemWideHotkeys(true)
    h.portal[0].events.failed('unavailable')
    service.suspendHotkeys(true)
    expect(h.portal[0].released).toBe(true)
    service.setHotkey('stop', 'F9')
    expect(h.portal).toHaveLength(1)
    expect(service.suspendHotkeys(false).problem).toBeNull()
    expect(h.portal[1].shortcuts.at(-1)?.id).toBe('stop-F9')
    service.setSystemWideHotkeys(false)
    expect(h.portal[1].released).toBe(true)
    expect(h.portal).toHaveLength(2)
  })

  it('binds again only for a changed playback key or after a failure', () => {
    service.setSystemWideHotkeys(true)
    service.setHotkey('rename', 'F4')
    expect(h.portal).toHaveLength(1)
    h.portal[0].events.failed('unavailable')
    service.setHotkey('rename', 'F6')
    expect(h.portal).toHaveLength(2)
  })

  it('does not ask again after the dialog was declined, until the keys or the switch change', () => {
    service.setSystemWideHotkeys(true)
    h.portal[0].events.failed('declined')
    service.suspendHotkeys(true)
    service.setHotkey('rename', 'F4')
    expect(service.suspendHotkeys(false).problem).toBe('declined')
    service.setHotkey('rename', 'F6')
    expect(h.portal).toHaveLength(1)
    service.suspendHotkeys(true)
    service.setHotkey('stop', 'F9')
    service.suspendHotkeys(false)
    expect(h.portal).toHaveLength(2)
    h.portal[1].events.failed('declined')
    service.setSystemWideHotkeys(false)
    service.setSystemWideHotkeys(true)
    expect(h.portal).toHaveLength(3)
  })

  it('gives Hyprland the config lines for the playback keys it would otherwise leave unbound', () => {
    h.desktop = 'hyprland'
    service.setHotkey('stop', '')
    expect(service.getHotkeyState().hyprlandBinds).toEqual([])
    service.setSystemWideHotkeys(true)
    expect(service.getHotkeyState().hyprlandBinds).toEqual(['bind playPause-Ctrl+Alt+P', 'bind next-Ctrl+Alt+PageDown', 'bind previous-Ctrl+Alt+PageUp'])
    h.desktop = 'gnome'
    expect(service.getHotkeyState().hyprlandBinds).toEqual([])
  })

  it('has KDE let go of the keys when they are switched off', () => {
    h.desktop = 'kde'
    service.setSystemWideHotkeys(false)
    service.setSystemWideHotkeys(true)
    service.setHotkey('stop', 'F9')
    expect(h.forgot).toBe(0)
    service.setSystemWideHotkeys(false)
    expect(h.portal.at(-1)?.released).toBe(true)
    expect(h.forgot).toBe(1)

    h.desktop = 'gnome'
    service.setSystemWideHotkeys(true)
    service.setSystemWideHotkeys(false)
    expect(h.forgot).toBe(1)
  })

  it('believes an empty trigger only from KDE', () => {
    h.desktop = 'hyprland'
    service.setSystemWideHotkeys(true)
    h.portal[0].events.bound(['next-Ctrl+Alt+PageDown'], ['next-Ctrl+Alt+PageDown'])
    expect(service.getHotkeyState().unassigned).toEqual([])
  })

  it('lets the desktop ask again only when the switch is turned on', () => {
    service.setSystemWideHotkeys(true)
    expect(h.portal[0].askAgain).toBe(true)
    h.portal[0].events.failed('unavailable')
    service.setHotkey('stop', 'F9')
    expect(h.portal[1].askAgain).toBe(false)
    service.setSystemWideHotkeys(true)
    expect(h.portal).toHaveLength(2)
    service.setSystemWideHotkeys(false)
    service.setSystemWideHotkeys(true)
    expect(h.portal[2].askAgain).toBe(true)
  })

  it('tells the editor that KDE\'s portal cannot take number pad keys', () => {
    h.desktop = 'kde'
    expect(service.getHotkeyState().padKeys).toBe(false)
    h.desktop = 'gnome'
    expect(service.getHotkeyState().padKeys).toBe(true)
    h.desktop = 'kde'
    h.x11 = true
    expect(service.getHotkeyState().padKeys).toBe(true)
  })

  it('leaves X11 and XWayland to the X server', () => {
    h.x11 = true
    expect(service.setSystemWideHotkeys(true).portal).toBe(false)
    expect(h.portal).toHaveLength(0)
    expect(h.registered.size).toBe(4)
  })
})

describe('playlist and wallpaper keys', () => {
  const press = (action: string) => service.runPlaybackHotkey(action as never, 'window')

  it('starts the playlist, or lets one that is up go on where it is', async () => {
    h.playlists.set('a', 'Mix')
    await press('playlist:a')
    expect(h.player.startPlaylist).toHaveBeenCalledWith('a')
    h.player.continuePlaylist.mockReturnValueOnce(true)
    await press('playlist:a')
    expect(h.player.startPlaylist).toHaveBeenCalledOnce()
    expect(h.player.continuePlaylist.mock.calls).toEqual([['a'], ['a']])
    await press('playlist:gone')
    expect(h.player.startPlaylist).toHaveBeenCalledOnce()
  })

  it('binds a playlist by its title, only while it is there, and frees the key of a deleted one', () => {
    h.x11 = false
    h.playlists.set('a', 'Mix')
    service.initHotkeys()
    service.setSystemWideHotkeys(true)
    service.setHotkey('playlist:a', 'Ctrl+Alt+1')
    expect(h.portal.at(-1)!.shortcuts.at(-1)).toEqual({ id: 'playlist_a-Ctrl+Alt+1', description: 'hotkeys.playPlaylist', combo: 'Ctrl+Alt+1' })

    h.playlists.delete('a')
    h.playlistsChanged[0]()
    expect(h.portal.at(-1)!.shortcuts.map(({ id }) => id)).not.toContain('playlist_a-Ctrl+Alt+1')
    expect(service.getHotkeyState().bindings['playlist:a']).toBe('Ctrl+Alt+1')
    service.forgetPlaylistHotkey('a')
    expect(service.getHotkeyState().bindings['playlist:a']).toBeUndefined()
  })

  it('does not try refused keys again on every playlist edit', () => {
    h.x11 = false
    service.initHotkeys()
    service.setSystemWideHotkeys(true)
    h.portal.at(-1)!.events.failed('unavailable')
    const asked = h.portal.length
    h.playlistsChanged[0]()
    expect(h.portal).toHaveLength(asked)
  })

  it('pauses the wallpapers and wakes them again', async () => {
    await press('pauseWallpapers')
    h.wallpapersPaused = true
    await press('pauseWallpapers')
    expect(h.setWallpapersPaused.mock.calls).toEqual([[true], [false]])
  })
})
