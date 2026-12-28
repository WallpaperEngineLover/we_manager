// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WallpaperMeta } from '@shared/types'
import { installElectronApi, type FakeElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import { t } from '../../i18n'

const modals = vi.hoisted(() => ({
  openOptimizeVideo: vi.fn<(id: string) => void>(),
  openPublish: vi.fn<(path?: string) => void>(),
  askSpanScreens: vi.fn<(screens: string[]) => Promise<string[] | null>>(),
  runQuickOptimize: vi.fn<(ids: string[], done: () => void) => void>(),
  quickRunning: { value: false }
}))
vi.mock('./OptimizeVideoModal', () => ({ openOptimizeVideo: modals.openOptimizeVideo }))
vi.mock('../workshop/PublishModal', () => ({ openPublish: modals.openPublish }))
vi.mock('./SpanScreensPrompt', () => ({ askSpanScreens: modals.askSpanScreens }))
vi.mock('../../hooks/useQuickOptimize', () => ({
  runQuickOptimize: modals.runQuickOptimize,
  useQuickOptimizeRunning: () => modals.quickRunning.value
}))

const { default: WallpaperContextMenu } = await import('./WallpaperContextMenu')

let fake: FakeElectronApi

const wp = (id: string, extra: Partial<WallpaperMeta> = {}): WallpaperMeta =>
  ({ id, title: `Title ${id}`, type: 'scene', source: 'workshop', tags: [], localPath: `/lib/${id}`, ...extra }) as WallpaperMeta

function open(wallpapers: WallpaperMeta[], extra: { onBrowseCreator?: (id: string) => void; onClose?: () => void } = {}) {
  const onClose = extra.onClose ?? vi.fn<() => void>()
  const view = renderWithProviders(
    <WallpaperContextMenu x={10} y={10} ids={wallpapers.map((w) => w.id)} wallpapers={wallpapers} onClose={onClose} onBrowseCreator={extra.onBrowseCreator} />
  )
  return { ...view, onClose }
}

const item = (key: Parameters<typeof t>[0]) => screen.queryByText(t(key))

beforeEach(() => {
  modals.quickRunning.value = false
  fake = installElectronApi({
    config: { get: { backupPath: '/backup', extraLibraries: [{ path: '/other', name: 'Other' }], splitScreens: {} } },
    wallpaper: { getTargets: ['*'] },
    folders: { getAll: [] },
    playlist: { getAll: [], addItems: undefined },
    steam: { getFavoriteIds: [], getVotedIds: [], getDislikedIds: [] },
    workshopLock: { get: { locked: false } },
    shell: { openPaths: undefined }
  })
})
afterEach(() => { vi.unstubAllGlobals() })

describe('what the menu offers', () => {
  it('offers backing up workshop wallpapers once a backup folder is set', async () => {
    open([wp('1')])
    await waitFor(() => { expect(item('backup.action')).toBeTruthy() })
    expect(item('verify.action')).toBeTruthy()
    expect(item('subscribe.unsubscribe')).toBeTruthy()
    expect(item('publish.menu')).toBeNull()
  })

  it('has no backup entry without a configured backup folder', async () => {
    fake.api.config.get.mockResolvedValue({ backupPath: null, extraLibraries: [] })
    open([wp('1')])
    await waitFor(() => { expect(item('menu.copyIds')).toBeTruthy() })
    await new Promise((r) => setTimeout(r, 20))
    expect(item('backup.action')).toBeNull()
  })

  it('offers publishing and optimizing for a single local video', () => {
    open([wp('1', { source: 'local', type: 'video' })])
    expect(item('publish.menu')).toBeTruthy()
    expect(item('optimize.action')).toBeTruthy()
    expect(item('quick.action')).toBeTruthy()
    expect(item('backup.action')).toBeNull()
  })

  it('hides the single-item entries for a selection of several and shows the count', () => {
    open([wp('1', { source: 'local', type: 'video' }), wp('2', { source: 'local', type: 'video' })])
    expect(item('publish.menu')).toBeNull()
    expect(item('optimize.action')).toBeNull()
    expect(item('quick.action')).toBeTruthy()
    expect(screen.getByText(t('menu.selected', { count: 2 }))).toBeTruthy()
  })

  it('hides the optimize entries while a quick optimize runs', () => {
    modals.quickRunning.value = true
    open([wp('1', { source: 'local', type: 'video' })])
    expect(item('optimize.action')).toBeNull()
    expect(item('quick.action')).toBeNull()
  })

  it('offers removing a backup only for backed up wallpapers', () => {
    open([wp('1', { backedUp: true })])
    expect(item('backup.delete')).toBeTruthy()
  })

  it('disables moving when the workshop folder is locked', async () => {
    fake.api.workshopLock.get.mockResolvedValue({ locked: true })
    open([wp('1')])
    await waitFor(() => { expect(item('transfer.moveLocked')).toBeTruthy() })
    expect((item('transfer.moveLocked')!.closest('button') as HTMLButtonElement).disabled).toBe(true)
  })

  it('offers the preview of a video and browsing the creator', () => {
    open([wp('1', { type: 'video', file: 'a.mp4' })])
    expect(item('menu.previewMedia')).toBeTruthy()
    expect(item('menu.browseCreator')).toBeTruthy()
    const local = open([wp('9', { source: 'local', id: 'folder' })])
    expect(local.container.textContent).toContain(t('menu.copyIds'))
  })
})

describe('adding the selection to a playlist', () => {
  it('lists the playlists and adds every selected wallpaper', async () => {
    localStorage.setItem('we-playlist-order', JSON.stringify(['b', 'a']))
    fake.api.playlist.getAll.mockResolvedValue([{ id: 'a', title: 'Alpha', items: [] }, { id: 'b', title: 'Beta', items: [] }])
    const { onClose } = open([wp('1'), wp('2')])
    fireEvent.click(screen.getByText(t('playlist.addSelection')))
    const beta = await screen.findByText('Beta')
    expect(beta.compareDocumentPosition(screen.getByText('Alpha')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(beta)
    expect(onClose).toHaveBeenCalled()
    await waitFor(() => { expect(screen.getByText(t('playlist.addedTo', { title: 'Beta' }))).toBeTruthy() })
    expect(fake.api.playlist.addItems).toHaveBeenCalledWith('b', ['1', '2'])
    localStorage.clear()
  })

  it('says so when there is no playlist yet', () => {
    open([wp('1')])
    fireEvent.click(screen.getByText(t('playlist.addSelection')))
    expect(screen.getByText(t('playlist.noPlaylists'))).toBeTruthy()
  })
})

describe('what the entries do', () => {
  it('copies the ids and closes', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve())
    vi.stubGlobal('navigator', { clipboard: { writeText }, languages: ['en'] })
    const { onClose } = open([wp('1'), wp('2')])
    fireEvent.click(screen.getByText(t('menu.copyIds')))
    expect(onClose).toHaveBeenCalled()
    await waitFor(() => { expect(writeText).toHaveBeenCalledWith('1\n2') })
  })

  it('backs a wallpaper up and refreshes the library', async () => {
    const { client } = open([wp('1')])
    const spy = vi.spyOn(client, 'invalidateQueries')
    await waitFor(() => { expect(item('backup.action')).toBeTruthy() })
    fireEvent.click(item('backup.action')!)
    await waitFor(() => { expect(fake.api.backup.item).toHaveBeenCalledWith('1') })
    await waitFor(() => { expect(spy).toHaveBeenCalledWith({ queryKey: ['library'] }) })
  })

  it('opens the optimize dialog, the publish dialog and the quick run', () => {
    open([wp('1', { source: 'local', type: 'video' })])
    fireEvent.click(item('optimize.action')!)
    expect(modals.openOptimizeVideo).toHaveBeenCalledWith('1')
    fireEvent.click(item('publish.menu')!)
    expect(modals.openPublish).toHaveBeenCalledWith('/lib/1')
    fireEvent.click(item('quick.action')!)
    expect(modals.runQuickOptimize).toHaveBeenCalledWith(['1'], expect.any(Function))
  })

  it('unsubscribes the selection', async () => {
    open([wp('1'), wp('2')])
    fireEvent.click(item('subscribe.unsubscribe')!)
    await waitFor(() => { expect(fake.api.steam.unsubscribe).toHaveBeenCalledTimes(2) })
  })

  it('deletes own folders from disk after asking, and unsubscribes only the workshop items', async () => {
    vi.stubGlobal('confirm', vi.fn<() => boolean>(() => true))
    fake.api.library.deleteLocal.mockResolvedValueOnce({ removed: 1, failed: [] })
    open([wp('1'), wp('my-video', { source: 'local' })])
    fireEvent.click(item('localDelete.action')!)
    await waitFor(() => { expect(fake.api.library.deleteLocal).toHaveBeenCalledWith(['my-video']) })
    fireEvent.click(item('subscribe.unsubscribe')!)
    await waitFor(() => { expect(fake.api.steam.unsubscribe).toHaveBeenCalledTimes(1) })
    expect(fake.api.steam.unsubscribe).toHaveBeenCalledWith('1')
  })

  it('offers no unsubscribe for an own folder', () => {
    open([wp('my-video', { source: 'local' })])
    expect(item('localDelete.action')).toBeTruthy()
    expect(item('subscribe.unsubscribe')).toBeNull()
  })

  it('says why a backup could not be removed', async () => {
    vi.stubGlobal('confirm', vi.fn<() => boolean>(() => true))
    fake.api.backup.remove.mockResolvedValueOnce({ removed: 0, failed: 1, keptDirs: [], reason: 'the drive is not mounted' })
    open([wp('1', { backedUp: true })])
    fireEvent.click(item('backup.delete')!)
    expect(await screen.findByText(/the drive is not mounted/)).toBeTruthy()
  })

  it('offers no unsubscribe for a backup, only deleting it', () => {
    open([wp('1', { source: 'backup', backedUp: true })])
    expect(item('backup.delete')).toBeTruthy()
    expect(item('subscribe.unsubscribe')).toBeNull()
  })

  it('shows what unsubscribing a selection frees, workshop folders only', () => {
    const mb = 1024 * 1024
    open([wp('1', { fileSize: 100 * mb }), wp('2', { fileSize: 50 * mb }), wp('3', { source: 'backup', fileSize: 900 * mb })])
    expect(screen.getByText('-150 MB')).toBeTruthy()
  })

  it('shows no freed size for a single wallpaper', () => {
    open([wp('1', { fileSize: 100 * 1024 * 1024 })])
    expect(screen.queryByText('-100 MB')).toBeNull()
  })

  it('closes with Escape without passing the key on', () => {
    const { onClose } = open([wp('1')])
    const behind = vi.fn<() => void>()
    window.addEventListener('keydown', behind)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    window.removeEventListener('keydown', behind)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(behind).not.toHaveBeenCalled()
  })

  it('has one submenu open at a time', async () => {
    open([wp('1')])
    await waitFor(() => { expect(item('transfer.copyTo')).toBeTruthy() })
    fireEvent.click(item('transfer.copyTo')!)
    fireEvent.click(item('transfer.moveTo')!)
    expect(screen.getAllByText('Other')).toHaveLength(1)
    fireEvent.click(item('transfer.moveTo')!)
    expect(screen.queryByText('Other')).toBeNull()
  })

  it('stays inside the window when entries are added later', () => {
    let grown!: () => void
    vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { grown = cb } observe() {} disconnect() {} })
    const { container } = open([wp('1')])
    const menu = container.querySelector<HTMLElement>('.fixed.min-w-\\[200px\\]')!
    menu.getBoundingClientRect = () => new DOMRect(0, 0, 200, window.innerHeight - 15)
    act(() => { grown() })
    expect(menu.style.top).toBe('8px')
  })

  it('votes only for what is on the Workshop', async () => {
    fake.api.steam.vote.mockResolvedValue({ ok: true })
    const { unmount } = open([wp('1'), wp('my-video', { source: 'local' })])
    fireEvent.click(screen.getByText(t('vote.like')))
    await waitFor(() => { expect(fake.api.steam.vote).toHaveBeenCalledWith('1', true) })
    expect(fake.api.steam.vote).toHaveBeenCalledTimes(1)
    unmount()
    open([wp('my-video', { source: 'local' })])
    expect(item('vote.like')).toBeNull()
    expect(item('menu.openWorkshop')).toBeNull()
  })

  it('votes for the selection', async () => {
    fake.api.steam.vote.mockResolvedValue({ ok: true })
    open([wp('1')])
    fireEvent.click(screen.getByText(t('vote.like')))
    await waitFor(() => { expect(fake.api.steam.vote).toHaveBeenCalledWith('1', true) })
  })

  it('opens the files and tells the creator browser which creator', async () => {
    const onBrowseCreator = vi.fn<(id: string) => void>()
    open([wp('1', { authorSteamId: '765' })], { onBrowseCreator })
    fireEvent.click(item('menu.openLocally')!)
    await waitFor(() => { expect(fake.api.shell.openPaths).toHaveBeenCalledWith(['/lib/1']) })
    fireEvent.click(item('menu.browseCreator')!)
    await waitFor(() => { expect(onBrowseCreator).toHaveBeenCalledWith('765') })
  })

  it('says when the creator cannot be found', async () => {
    open([wp('1')])
    fake.api.workshop.getItem.mockResolvedValue(null)
    fireEvent.click(item('menu.browseCreator')!)
    await waitFor(() => { expect(document.body.textContent).toContain(t('creator.notFound')) })
  })

  it('copies to another library', async () => {
    fake.api.library.transfer.mockResolvedValue({ done: 1, alreadyThere: 0, failed: [] })
    open([wp('1')])
    await waitFor(() => { expect(item('transfer.copyTo')).toBeTruthy() })
    fireEvent.mouseEnter(item('transfer.copyTo')!)
    fireEvent.click(item('transfer.copyTo')!)
    const target = await screen.findByText('Other')
    fireEvent.click(target)
    await waitFor(() => { expect(fake.api.library.transfer).toHaveBeenCalledWith(['1'], '/other', 'copy') })
  })
})
