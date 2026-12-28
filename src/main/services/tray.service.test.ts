import { beforeEach, describe, expect, it, vi } from 'vitest'

type Item = { label?: string; type?: string; enabled?: boolean; click?: () => void }

const m = vi.hoisted(() => ({
  menus: [] as Item[][],
  tray: null as null | { setToolTip: ReturnType<typeof vi.fn>; setContextMenu: ReturnType<typeof vi.fn>; on: ReturnType<typeof vi.fn>; destroy: ReturnType<typeof vi.fn>; click?: () => void },
  trays: 0,
  state: { playlistId: null as string | null, isPlaying: false },
  playlists: [] as { id: string; title: string }[],
  editor: undefined as string | undefined,
  listeners: [] as (() => void)[],
  playlistListeners: [] as (() => void)[],
  quit: vi.fn<() => void>(),
  pause: vi.fn<() => void>(),
  resume: vi.fn<() => void>(),
  next: vi.fn<() => Promise<void>>(() => Promise.resolve()),
  message: vi.fn<(options: { message: string }) => Promise<void>>(() => Promise.resolve()),
  launch: vi.fn<() => Promise<{ ok: boolean; message?: string }>>(() => Promise.resolve({ ok: true }))
}))

vi.mock('electron', () => {
  class Tray {
    handlers: Record<string, () => void> = {}
    setToolTip = vi.fn<(t: string) => void>()
    setContextMenu = vi.fn<(menu: unknown) => void>()
    destroy = vi.fn<() => void>()
    on = vi.fn<(e: string, cb: () => void) => void>((e, cb) => { this.handlers[e] = cb })
    constructor() { m.trays++; m.tray = this as never }
  }
  return {
    Tray,
    Menu: { buildFromTemplate: (items: Item[]) => { m.menus.push(items); return { items } } },
    nativeImage: { createFromPath: () => ({ resize: () => ({}) }) },
    app: { quit: m.quit },
    dialog: { showMessageBox: m.message }
  }
})
vi.mock('./playlist-player.service', () => ({
  getPlaybackState: () => m.state,
  getPlaybackStates: () => [m.state],
  togglePlayback: () => undefined,
  nextItem: m.next,
  previousItem: () => undefined,
  pausePlaylist: m.pause,
  resumePlaylist: m.resume,
  onPlaybackStateChanged: (cb: () => void) => { m.listeners.push(cb); return () => { m.listeners.splice(m.listeners.indexOf(cb), 1) } }
}))
vi.mock('./playlist-pause.service', () => ({ setWallpapersPaused: () => undefined }))
vi.mock('./playlist.service', () => ({
  getAllPlaylists: () => m.playlists,
  onPlaylistsChanged: (cb: () => void) => { m.playlistListeners.push(cb); return () => { m.playlistListeners.splice(m.playlistListeners.indexOf(cb), 1) } }
}))
vi.mock('./editor.service', () => ({ findEditorBinary: () => m.editor, launchEditor: m.launch }))
vi.mock('../i18n', () => ({ t: (k: string, p?: { title?: string }) => (p?.title ? `${k}:${p.title}` : k) }))
vi.mock('../../../resources/icon.png?asset', () => ({ default: '/icon.png' }))

const svc = await import('./tray.service')
const { setMainWindow } = await import('../utils/notifyWindow')
const { setCommandForwarder } = await import('./playback-control')

const win = (visible = true, minimized = false) => ({
  isDestroyed: () => false, isVisible: () => visible, isMinimized: () => minimized,
  hide: vi.fn<() => void>(), show: vi.fn<() => void>(), restore: vi.fn<() => void>(), focus: vi.fn<() => void>()
})
function createTray(w = win()) {
  setMainWindow(w as never)
  svc.createTray()
  return w
}
const last = () => m.menus.at(-1)!
const byLabel = (label: string) => last().find((i) => i.label === label)!

beforeEach(() => {
  vi.clearAllMocks()
  svc.destroyTray()
  m.menus = []
  m.trays = 0
  m.state = { playlistId: null, isPlaying: false }
  m.playlists = []
  m.editor = undefined
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('the tray', () => {
  it('is created once with a menu', () => {
    const w = win()
    createTray(w)
    createTray(w)
    expect(m.trays).toBe(1)
    expect(m.tray!.setToolTip).toHaveBeenCalledWith('WE Manager')
    expect(m.menus).toHaveLength(1)
  })

  it('shows or hides the window from the menu and from a click on the icon', () => {
    const w = createTray(win(true))
    byLabel('tray.hide').click!()
    expect(w.hide).toHaveBeenCalled()
    svc.destroyTray()
    const hidden = createTray(win(false))
    byLabel('tray.show').click!()
    expect(hidden.show).toHaveBeenCalled()
    ;(m.tray as unknown as { handlers: Record<string, () => void> }).handlers.click()
    expect(hidden.show).toHaveBeenCalledTimes(2)
  })

  it('brings a minimized window back instead of hiding it', () => {
    const w = createTray(win(true, true))
    byLabel('tray.show').click!()
    expect(w.hide).not.toHaveBeenCalled()
    expect(w.restore).toHaveBeenCalled()
    expect(w.show).toHaveBeenCalled()
  })

  it('names what the window entry does after a refresh', () => {
    createTray(win(true))
    setMainWindow(win(false) as never)
    svc.refreshTray()
    expect(byLabel('tray.show')).toBeTruthy()
  })

  it('keeps an ampersand in a playlist name and follows a new name', () => {
    m.state = { playlistId: 'p', isPlaying: true }
    m.playlists = [{ id: 'p', title: 'R&B' }]
    createTray()
    expect(byLabel('tray.playing:R&&B')).toBeTruthy()
    m.playlists = [{ id: 'p', title: 'Soul' }]
    m.playlistListeners[0]()
    expect(byLabel('tray.playing:Soul')).toBeTruthy()
    svc.destroyTray()
    expect(m.playlistListeners).toHaveLength(0)
  })

  it('shows what plays and enables the controls only with a playlist', () => {
    createTray()
    expect(byLabel('tray.noPlaylist').enabled).toBe(false)
    expect(byLabel('common.resume').enabled).toBe(false)
    svc.destroyTray()
    m.menus = []
    m.state = { playlistId: 'p', isPlaying: true }
    m.playlists = [{ id: 'p', title: 'Mix' }]
    createTray()
    expect(byLabel('tray.playing:Mix')).toBeTruthy()
    expect(byLabel('common.pause').enabled).toBe(true)
    byLabel('common.pause').click!()
    expect(m.pause).toHaveBeenCalled()
  })

  it('resumes a paused playlist and skips to the next item, then rebuilds the menu', async () => {
    m.state = { playlistId: 'p', isPlaying: false }
    createTray()
    byLabel('common.resume').click!()
    expect(m.resume).toHaveBeenCalled()
    const before = m.menus.length
    byLabel('tray.next').click!()
    await vi.waitFor(() => { expect(m.menus.length).toBeGreaterThan(before) })
    expect(m.next).toHaveBeenCalled()
  })

  it('asks a server for what the entry says, also when that does something else than this PC', () => {
    const sent: string[] = []
    setCommandForwarder((command) => sent.push(command), () => ({ playlistId: 'p', isPlaying: true, currentItemId: '1' }))
    m.state = { playlistId: 'p', isPlaying: false }
    createTray()
    byLabel('common.resume').click!()
    setCommandForwarder(null)
    expect(sent).toEqual(['resume'])
    expect(m.resume).toHaveBeenCalled()
  })

  it('rebuilds when the playback changes, and stops listening once destroyed', () => {
    createTray()
    expect(m.listeners).toHaveLength(1)
    m.listeners[0]()
    expect(m.menus).toHaveLength(2)
    svc.destroyTray()
    expect(m.listeners).toHaveLength(0)
    expect(m.tray!.destroy).toHaveBeenCalled()
  })

  it('offers the editor only when it is installed and shows a failed start', async () => {
    createTray()
    expect(last().some((i) => i.label === 'settings.editorOpen')).toBe(false)
    svc.destroyTray()
    m.editor = '/bin/lwe-editor'
    m.launch.mockResolvedValueOnce({ ok: false, message: 'broken' })
    createTray()
    byLabel('settings.editorOpen').click!()
    await Promise.resolve()
    await Promise.resolve()
    expect(console.error).toHaveBeenCalled()
    expect(m.message).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', message: 'settings.editorFailed' }))
  })

  it('quits the app', () => {
    createTray()
    byLabel('tray.quit').click!()
    expect(m.quit).toHaveBeenCalled()
  })

  it('does nothing when refreshed without a tray', () => {
    expect(() => svc.refreshTray()).not.toThrow()
    expect(() => svc.destroyTray()).not.toThrow()
  })
})
