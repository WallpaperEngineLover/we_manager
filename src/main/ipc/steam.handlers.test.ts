import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { IpcChannels } from '@shared/ipc-channels'
import type { ResumeHandlers } from '../services/workshop-lock.service'
import { WorkshopLockedError, setLockedRoot } from '../utils/workshopLockState'

type Handler = (...args: unknown[]) => Promise<unknown>
const ipc = new Map<string, Handler>()
const state = vi.hoisted(() => ({
  identity: 'wallpaper-engine',
  subscribed: [] as string[],
  entries: new Map<string, Record<string, unknown>>(),
  installer: null as null | ((id: string) => Promise<boolean>),
  resume: null as null | ResumeHandlers
}))

const steamMock = vi.hoisted(() => ({
  subscribeToItem: vi.fn<(id: bigint) => Promise<void>>(async () => {}),
  unsubscribeFromItem: vi.fn<(id: bigint) => Promise<void>>(async () => {}),
  downloadItem: vi.fn<(id: bigint) => Promise<void>>(async () => {}),
  getSubscribedItems: vi.fn<() => Promise<string[]>>(async () => state.subscribed),
  getItemState: vi.fn<(id: bigint) => Promise<number>>(async () => 0),
  fetchItemState: vi.fn<(id: bigint) => Promise<number>>(async () => 32),
  getDownloadInfo: vi.fn<(id: bigint) => Promise<unknown>>(async () => null),
  ITEM_STATE_SUBSCRIBED: 1,
  ITEM_STATE_INSTALLED: 4,
  ITEM_STATE_NEEDS_UPDATE: 8,
  ITEM_STATE_DOWNLOADING: 16,
  ITEM_STATE_DOWNLOAD_PENDING: 32,
  isSteamRunning: () => true,
  isSteamAllowed: () => true
}))
const lockMock = vi.hoisted(() => ({
  reportBlocked: vi.fn<(kind: string, id: string) => void>(),
  dropBlocked: vi.fn<(kind: string, id: string) => void>(),
  setResumeHandlers: vi.fn<(h: ResumeHandlers) => void>()
}))
const libraryMock = vi.hoisted(() => ({
  getWallpaper: vi.fn<(id: string) => Record<string, unknown> | undefined>(),
  updateWallpaper: vi.fn<(id: string, patch: Record<string, unknown>) => void>(),
  deleteWallpaper: vi.fn<(id: string) => void>(),
  scanLibrary: vi.fn<() => Promise<void>>(async () => {}),
  importWallpaperById: vi.fn<(id: string) => Promise<unknown>>(async () => null)
}))

vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, fn: Handler) => ipc.set(channel, fn) },
  BrowserWindow: {}
}))
vi.mock('timers/promises', () => ({ setTimeout: async () => {} }))
vi.mock('../services/steam.service', () => steamMock)
vi.mock('../services/library.service', () => libraryMock)
vi.mock('../services/backup.service', () => ({
  resolveBackupDir: () => null,
  hasBackupFiles: async () => false,
  previewInBackup: async () => null
}))
vi.mock('../services/workshop-verify.service', () => ({ restoreRepairStashes: async () => {} }))
vi.mock('../services/workshop.service', () => ({ isWallpaperEngineItem: () => true }))
vi.mock('../services/config.service', () => ({ getSteamIdentity: () => state.identity }))
vi.mock('../services/workshop-lock.service', () => lockMock)
vi.mock('../services/dependency.service', () => ({ setDependencyInstaller: (fn: (id: string) => Promise<boolean>) => { state.installer = fn } }))
vi.mock('../utils/paths', () => ({ getWorkshopPath: () => root }))
vi.mock('../i18n', () => ({ t: (key: string) => key }))

const { registerSteamHandlers } = await import('./steam.handlers')

let root = ''
const win = { isDestroyed: () => true, webContents: { send: vi.fn<(c: string, p: unknown) => void>() } } as never

function addItem(id: string): string {
  const dir = path.join(root, id)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'project.json'), '{}')
  return dir
}

function entry(id: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const meta = { id, source: 'workshop', subscribed: true, localPath: path.join(root, id), ...extra }
  state.entries.set(id, meta)
  return meta
}

const subscribedList = (): Promise<string[]> => steamMock.getSubscribedItems()
const call = (channel: string, ...args: unknown[]): Promise<unknown> => ipc.get(channel)!({}, ...args)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'wem-steam-handlers-'))
  ipc.clear()
  state.identity = 'wallpaper-engine'
  state.subscribed = []
  state.entries.clear()
  for (const fn of [...Object.values(steamMock), ...Object.values(lockMock), ...Object.values(libraryMock)]) {
    if (vi.isMockFunction(fn)) fn.mockClear()
  }
  libraryMock.getWallpaper.mockImplementation((id) => state.entries.get(id))
  libraryMock.updateWallpaper.mockImplementation((id, patch) => {
    const current = state.entries.get(id)
    if (current) Object.assign(current, patch)
  })
  registerSteamHandlers(win)
  state.resume = lockMock.setResumeHandlers.mock.calls.at(-1)![0]
})

afterEach(() => {
  setLockedRoot(null)
  vi.useRealTimers()
  fs.rmSync(root, { recursive: true, force: true })
})

describe('subscribing while the workshop folder is locked', () => {
  it('starts the download when the folder is writable', async () => {
    expect(await call(IpcChannels.STEAM_SUBSCRIBE, '111')).toEqual({ ok: true, locked: false, installed: false })
    expect(steamMock.downloadItem).toHaveBeenCalledWith(111n)
    expect(lockMock.reportBlocked).not.toHaveBeenCalled()
  })

  it('subscribes but waits for the unlock when the item has no files', async () => {
    setLockedRoot(root)
    expect(await call(IpcChannels.STEAM_SUBSCRIBE, '111')).toEqual({ ok: true, locked: true, installed: false })
    expect(steamMock.subscribeToItem).toHaveBeenCalledWith(111n)
    expect(steamMock.downloadItem).not.toHaveBeenCalled()
    expect(lockMock.reportBlocked).toHaveBeenCalledWith('subscribe', '111')
  })

  it('reports an item that is still in the folder as installed, not as a failed download', async () => {
    addItem('111')
    entry('111', { subscribed: false })
    setLockedRoot(root)
    expect(await call(IpcChannels.STEAM_SUBSCRIBE, '111')).toEqual({ ok: true, locked: false, installed: true })
    expect(libraryMock.updateWallpaper).toHaveBeenCalledWith('111', { subscribed: true })
    expect(lockMock.reportBlocked).not.toHaveBeenCalled()
    expect(lockMock.dropBlocked).toHaveBeenCalledWith('unsubscribe', '111')
    expect(steamMock.downloadItem).not.toHaveBeenCalled()
  })

  it('lets a dependency install fail with the lock error instead of a subscribe failure', async () => {
    setLockedRoot(root)
    await expect(state.installer!('222')).rejects.toBeInstanceOf(WorkshopLockedError)
    expect(steamMock.subscribeToItem).toHaveBeenCalledWith(222n)
  })

  it('does not fail a dependency install that finds its files in place', async () => {
    addItem('222')
    entry('222')
    setLockedRoot(root)
    await expect(state.installer!('222')).resolves.toBe(true)
  })
})

describe('unsubscribing', () => {
  it('removes the files and the entry when the folder is writable', async () => {
    const dir = addItem('111')
    entry('111')
    expect(await call(IpcChannels.STEAM_UNSUBSCRIBE, '111')).toEqual({ ok: true })
    expect(fs.existsSync(dir)).toBe(false)
    expect(libraryMock.deleteWallpaper).toHaveBeenCalledWith('111')
  })

  it('keeps files and entry while the folder is locked and queues the removal', async () => {
    const dir = addItem('111')
    entry('111')
    setLockedRoot(root)
    expect(await call(IpcChannels.STEAM_UNSUBSCRIBE, '111')).toEqual({ ok: true })
    expect(fs.existsSync(dir)).toBe(true)
    expect(libraryMock.deleteWallpaper).not.toHaveBeenCalled()
    expect(libraryMock.updateWallpaper).toHaveBeenCalledWith('111', { subscribed: false, downloading: false, downloadFailed: false })
    expect(lockMock.reportBlocked).toHaveBeenCalledWith('unsubscribe', '111')
  })

  it('has nothing to wait for when the locked folder holds no files of the item', async () => {
    entry('111')
    setLockedRoot(root)
    expect(await call(IpcChannels.STEAM_UNSUBSCRIBE, '111')).toEqual({ ok: true })
    expect(libraryMock.deleteWallpaper).toHaveBeenCalledWith('111')
    expect(lockMock.reportBlocked).not.toHaveBeenCalled()
  })

  it('drops a waiting download of the item', async () => {
    entry('111', { source: 'backup' })
    await call(IpcChannels.STEAM_UNSUBSCRIBE, '111')
    expect(lockMock.dropBlocked).toHaveBeenCalledWith('subscribe', '111')
  })
})

describe('carrying out waiting changes after the unlock', () => {
  it('starts a download only for an item Steam still lists', async () => {
    state.subscribed = ['111']
    await state.resume!.subscribe('111', subscribedList)
    await state.resume!.subscribe('999', subscribedList)
    expect(steamMock.downloadItem.mock.calls.map((c) => c[0])).toEqual([111n])
  })

  it('starts the download when Steam has not synced yet and lists nothing', async () => {
    state.subscribed = []
    await state.resume!.subscribe('111', subscribedList)
    expect(steamMock.downloadItem).toHaveBeenCalledWith(111n)
  })

  it('finishes an app-side unsubscribe once Steam clearly no longer lists the item', async () => {
    const dir = addItem('111')
    entry('111', { subscribed: false })
    state.subscribed = ['222']
    expect(await state.resume!.unsubscribe('111', subscribedList)).toBe(false)
    expect(fs.existsSync(dir)).toBe(false)
    expect(libraryMock.deleteWallpaper).toHaveBeenCalledWith('111')
  })

  it('keeps the files when the item was subscribed again in Steam', async () => {
    const dir = addItem('111')
    entry('111', { subscribed: false })
    state.subscribed = ['111']
    await state.resume!.unsubscribe('111', subscribedList)
    expect(fs.existsSync(dir)).toBe(true)
    expect(libraryMock.deleteWallpaper).not.toHaveBeenCalled()
    expect(libraryMock.updateWallpaper).toHaveBeenCalledWith('111', { subscribed: true })
  })

  it('deletes nothing yet when Steam answers with an empty list and knows nothing of the item, so the replay tries again', async () => {
    const dir = addItem('111')
    entry('111', { subscribed: false })
    state.subscribed = []
    steamMock.fetchItemState.mockResolvedValueOnce(0)
    await expect(state.resume!.unsubscribe('111', subscribedList)).rejects.toThrow('does not know')
    expect(fs.existsSync(dir)).toBe(true)
    expect(libraryMock.deleteWallpaper).not.toHaveBeenCalled()
  })

  it('finishes the unsubscribe on the last try when Steam still knows nothing of the item', async () => {
    const dir = addItem('111')
    entry('111', { subscribed: false })
    state.subscribed = []
    steamMock.fetchItemState.mockResolvedValueOnce(0)
    await state.resume!.unsubscribe('111', subscribedList, true)
    expect(fs.existsSync(dir)).toBe(false)
    expect(libraryMock.deleteWallpaper).toHaveBeenCalledWith('111')
  })

  it('fails, so the replay tries again, when Steam cannot be asked for the item', async () => {
    const dir = addItem('111')
    entry('111', { subscribed: false })
    state.subscribed = []
    steamMock.fetchItemState.mockRejectedValueOnce(new Error('Steam not running'))
    await expect(state.resume!.unsubscribe('111', subscribedList)).rejects.toThrow('Steam not running')
    expect(fs.existsSync(dir)).toBe(true)
    expect(libraryMock.deleteWallpaper).not.toHaveBeenCalled()
  })

  it('finishes the unsubscribe of the last subscription: empty list, files known, not subscribed', async () => {
    const dir = addItem('111')
    entry('111', { subscribed: false })
    state.subscribed = []
    steamMock.fetchItemState.mockResolvedValueOnce(4)
    await state.resume!.unsubscribe('111', subscribedList)
    expect(fs.existsSync(dir)).toBe(false)
    expect(libraryMock.deleteWallpaper).toHaveBeenCalledWith('111')
  })

  it('keeps an item whose own state says subscribed although the list is empty', async () => {
    const dir = addItem('111')
    entry('111', { subscribed: false })
    state.subscribed = []
    steamMock.fetchItemState.mockResolvedValueOnce(5)
    await state.resume!.unsubscribe('111', subscribedList)
    expect(fs.existsSync(dir)).toBe(true)
    expect(libraryMock.updateWallpaper).toHaveBeenCalledWith('111', { subscribed: true })
  })

  it('deletes nothing when the list is not Wallpaper Engine\'s', async () => {
    const dir = addItem('111')
    entry('111', { subscribed: false })
    state.identity = 'spacewar'
    state.subscribed = ['222']
    await state.resume!.unsubscribe('111', subscribedList)
    expect(fs.existsSync(dir)).toBe(true)
    expect(libraryMock.deleteWallpaper).not.toHaveBeenCalled()
    expect(steamMock.getSubscribedItems).not.toHaveBeenCalled()
  })

  it('asks for a library scan after a backed-up item', async () => {
    entry('111', { source: 'backup', subscribed: false })
    expect(await state.resume!.unsubscribe('111', subscribedList)).toBe(true)
  })

  it('keeps an entry whose backup took over while Steam was asked', async () => {
    const meta = entry('78', { subscribed: false })
    state.subscribed = ['1']
    steamMock.getSubscribedItems.mockImplementationOnce(async () => {
      state.entries.set('78', { ...meta, source: 'backup' })
      return ['1']
    })
    await expect(state.resume!.unsubscribe('78', subscribedList)).resolves.toBe(true)
    expect(libraryMock.deleteWallpaper).not.toHaveBeenCalled()
  })

  it('leaves an entry alone that is still subscribed', async () => {
    const dir = addItem('111')
    entry('111')
    state.subscribed = ['222']
    await state.resume!.unsubscribe('111', subscribedList)
    expect(fs.existsSync(dir)).toBe(true)
  })
})

describe('resuming a subscribe', () => {
  it('still starts the download when Steam does not answer with its subscription list', async () => {
    steamMock.getSubscribedItems.mockRejectedValueOnce(new Error('Steam did not answer'))
    await state.resume!.subscribe('111', subscribedList)
    expect(steamMock.downloadItem).toHaveBeenCalledWith(111n)
  })
})

describe('what counts as work in the way of the lock', () => {
  it('stops counting a download Steam keeps pending without any movement', async () => {
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    const live = { destroyed: false, isDestroyed: () => live.destroyed, webContents: { send: vi.fn<(c: string, p: unknown) => void>() } }
    registerSteamHandlers(live as never)
    const itemWorkRunning = lockMock.setResumeHandlers.mock.calls.at(-1)![0].itemWorkRunning

    await call(IpcChannels.STEAM_SUBSCRIBE, '111')
    await vi.advanceTimersByTimeAsync(1000)
    expect(itemWorkRunning!()).toBe(true)

    await vi.advanceTimersByTimeAsync(3 * 60 * 1000)
    expect(itemWorkRunning!()).toBe(false)

    live.destroyed = true
    await vi.advanceTimersByTimeAsync(1000)
  })

  it('keeps counting a second download of an item whose first poll has ended', async () => {
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    const live = { destroyed: false, isDestroyed: () => live.destroyed, webContents: { send: vi.fn<(c: string, p: unknown) => void>() } }
    registerSteamHandlers(live as never)
    const itemWorkRunning = lockMock.setResumeHandlers.mock.calls.at(-1)![0].itemWorkRunning

    await call(IpcChannels.STEAM_SUBSCRIBE, '111')
    await call(IpcChannels.STEAM_SUBSCRIBE, '111')
    steamMock.fetchItemState.mockResolvedValueOnce(5)
    await vi.advanceTimersByTimeAsync(1000)
    expect(itemWorkRunning!()).toBe(true)

    live.destroyed = true
    await vi.advanceTimersByTimeAsync(1000)
  })

  it('keeps counting a download whose whole percent does not change but whose bytes do', async () => {
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    let bytes = 0
    steamMock.getDownloadInfo.mockImplementation(async () => ({ itemId: '111', bytesDownloaded: bytes, bytesTotal: 1e12, percentage: 0, status: 'downloading' }))
    const live = { destroyed: false, isDestroyed: () => live.destroyed, webContents: { send: vi.fn<(c: string, p: unknown) => void>() } }
    registerSteamHandlers(live as never)
    const itemWorkRunning = lockMock.setResumeHandlers.mock.calls.at(-1)![0].itemWorkRunning

    try {
      await call(IpcChannels.STEAM_SUBSCRIBE, '111')
      for (let minute = 0; minute < 6; minute++) {
        bytes += 1000
        await vi.advanceTimersByTimeAsync(60_000)
        expect(itemWorkRunning!()).toBe(true)
      }
    } finally {
      steamMock.getDownloadInfo.mockImplementation(async () => null)
      live.destroyed = true
      await vi.advanceTimersByTimeAsync(1000)
    }
  })
})
