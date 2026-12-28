import { beforeEach, describe, expect, it, vi } from 'vitest'
import { IpcChannels } from '@shared/ipc-channels'

type Handler = (...args: unknown[]) => unknown
const handlers = new Map<string, Handler>()

const openExternal = vi.hoisted(() => vi.fn<(url: string) => Promise<void>>(async () => {}))
vi.mock('electron', () => ({ ipcMain: { handle: (c: string, fn: Handler) => handlers.set(c, fn) }, shell: { openExternal }, BrowserWindow: {} }))
vi.mock('../services/steam.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/library.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/workshop-verify.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/config.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/workshop-lock.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/dependency.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/steam-download', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/workshop.service', () => ({ isWallpaperEngineItem: async (id: string) => id !== '666' }))
vi.mock('../services/backup.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/steam-repair', async () => (await import('../test-utils/autoMock')).auto({ repairing: new Set() }))
vi.mock('../services/steam-unsubscribe', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../utils/workshopLockState', async () => (await import('../test-utils/autoMock')).auto({ WorkshopLockedError: class extends Error {} }))
vi.mock('../utils/notifyWindow', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../i18n', async () => (await import('../test-utils/autoMock')).auto({ t: (k: string) => k }))

const { spy } = await import('../test-utils/autoMock')
const steam = await import('../services/steam.service')
const config = await import('../services/config.service')
const library = await import('../services/library.service')
const verify = await import('../services/workshop-verify.service')
const lock = await import('../services/workshop-lock.service')
const dependency = await import('../services/dependency.service')
const download = await import('../services/steam-download')
const repair = await import('../services/steam-repair')
const unsub = await import('../services/steam-unsubscribe')
const lockState = await import('../utils/workshopLockState')
const notify = await import('../utils/notifyWindow')
const { registerSteamHandlers } = await import('./steam.handlers')

const win = {} as never
registerSteamHandlers(win)
const installDependency = spy(dependency.setDependencyInstaller).mock.calls[0][0] as (id: string) => Promise<boolean>
const call = async (channel: string, ...args: unknown[]) => handlers.get(channel)!({}, ...args)

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('subscribing', () => {
  it('reports whether the folder was locked or the item already installed', async () => {
    spy(download.subscribeAndDownload).mockResolvedValueOnce('locked')
    await expect(call(IpcChannels.STEAM_SUBSCRIBE, '1')).resolves.toEqual({ ok: true, locked: true, installed: false })
    spy(download.subscribeAndDownload).mockResolvedValueOnce('installed')
    await expect(call(IpcChannels.STEAM_SUBSCRIBE, '1')).resolves.toEqual({ ok: true, locked: false, installed: true })
    spy(download.subscribeAndDownload).mockResolvedValueOnce('started')
    await expect(call(IpcChannels.STEAM_SUBSCRIBE, '1')).resolves.toEqual({ ok: true, locked: false, installed: false })
  })

  it('installs a dependency for the preset code, and fails when the folder is locked', async () => {
    const install = installDependency
    spy(download.subscribeAndDownload).mockResolvedValueOnce('installed')
    await expect(install('9')).resolves.toBe(true)
    spy(download.subscribeAndDownload).mockResolvedValueOnce('started')
    await expect(install('9')).resolves.toBe(false)
    spy(download.subscribeAndDownload).mockResolvedValueOnce('locked')
    await expect(install('9')).rejects.toBeInstanceOf(lockState.WorkshopLockedError as never)
  })
})

describe('the base of a preset', () => {
  it('is not subscribed to when it belongs to another game', async () => {
    await expect(installDependency('666')).rejects.toThrow('dependency.notWallpaper')
    expect(download.subscribeAndDownload).not.toHaveBeenCalled()
  })
})

describe('unsubscribing', () => {
  it('only updates the entry of an item that is not a workshop copy', async () => {
    spy(library.getWallpaper).mockReturnValue({ id: '1', source: 'backup', localPath: '/b/1' })
    await expect(call(IpcChannels.STEAM_UNSUBSCRIBE, '1')).resolves.toEqual({ ok: true })
    expect(steam.unsubscribeFromItem).toHaveBeenCalledWith(1n)
    expect(library.updateWallpaper).toHaveBeenCalledWith('1', { subscribed: false, downloading: false, downloadFailed: false })
    expect(unsub.finishUnsubscribe).not.toHaveBeenCalled()
  })

  it('keeps the files and reports it while the workshop folder is locked', async () => {
    spy(library.getWallpaper).mockReturnValue({ id: '1', source: 'workshop', localPath: '/ws/1' })
    spy(unsub.finishUnsubscribe).mockRejectedValueOnce(new lockState.WorkshopLockedError('locked'))
    await call(IpcChannels.STEAM_UNSUBSCRIBE, '1')
    expect(library.updateWallpaper).toHaveBeenCalledWith('1', { subscribed: false, downloading: false, downloadFailed: false })
    expect(lock.reportBlocked).toHaveBeenCalledWith('unsubscribe', '1')
  })

  it('goes by the entry as it is once Steam took the unsubscribe', async () => {
    const before = { id: '1', source: 'workshop', localPath: '/ws/1' }
    const after = { ...before, backedUp: true, backupDir: '/b/1' }
    spy(library.getWallpaper).mockReturnValue(before)
    spy(steam.unsubscribeFromItem).mockImplementationOnce(async () => { spy(library.getWallpaper).mockReturnValue(after) })
    await call(IpcChannels.STEAM_UNSUBSCRIBE, '1')
    expect(unsub.finishUnsubscribe).toHaveBeenCalledWith('1', after)
    expect(download.stopDownloadPolls).toHaveBeenCalledWith('1')
  })

  it('removes everything for a normal workshop item', async () => {
    const wallpaper = { id: '1', source: 'workshop', localPath: '/ws/1' }
    spy(library.getWallpaper).mockReturnValue(wallpaper)
    await call(IpcChannels.STEAM_UNSUBSCRIBE, '1')
    expect(lock.dropBlocked).toHaveBeenCalledWith('subscribe', '1')
    expect(unsub.finishUnsubscribe).toHaveBeenCalledWith('1', wallpaper)
  })
})

describe('repairing and verifying', () => {
  it('fails a redownload that did not start', async () => {
    spy(repair.repairItem).mockResolvedValueOnce(null)
    await expect(call(IpcChannels.STEAM_REDOWNLOAD, '5')).rejects.toThrow(/did not start/)
    spy(repair.repairItem).mockResolvedValueOnce({ done: Promise.resolve() })
    await expect(call(IpcChannels.STEAM_REDOWNLOAD, '5')).resolves.toEqual({ ok: true })
  })

  it('counts repairs that started and failed, and reports the progress as they finish', async () => {
    spy(repair.repairItem).mockImplementation(async (_w: unknown, id: string) => {
      if (id === 'busy') return null
      if (id === 'bad') throw new Error('locked')
      return { done: Promise.resolve() }
    })
    await expect(call(IpcChannels.STEAM_REPAIR, ['a', 'busy', 'bad', 'b'])).resolves.toEqual({ started: 2, failed: 2 })
    await new Promise((r) => setTimeout(r, 0))
    const payloads = spy(notify.notifyWindow).mock.calls.map((c) => c[2] as { done: number; total: number })
    expect(payloads.at(-1)).toEqual({ done: 2, total: 2 })
  })

  it('passes verify progress on, but not every single step', async () => {
    let report!: (done: number, total: number) => void
    spy(verify.verifyItems).mockImplementation((_ids: unknown, cb: typeof report) => { report = cb; return Promise.resolve({ checked: 3 }) })
    await call(IpcChannels.STEAM_VERIFY, ['1'])
    report(0, 100)
    report(1, 100)
    report(2, 100)
    report(100, 100)
    const done = spy(notify.notifyWindow).mock.calls.map((c) => (c[2] as { done: number }).done)
    expect(done[0]).toBe(0)
    expect(done).not.toContain(2)
    expect(done.at(-1)).toBe(100)
  })
})

describe('votes and lookups', () => {
  it('votes and favorites', async () => {
    await expect(call(IpcChannels.STEAM_VOTE, '7', true)).resolves.toEqual({ ok: true })
    expect(steam.voteOnItemAndConfirm).toHaveBeenCalledWith(7n, true)
    await expect(call(IpcChannels.STEAM_FAVORITE, '7', false)).resolves.toEqual({ ok: true })
    await call(IpcChannels.STEAM_OPEN_WORKSHOP, '7')
    expect(steam.openWorkshopItemOverlay).toHaveBeenCalledWith(7n)
  })

  it('opens the page in the browser while Steam is blocked', async () => {
    spy(config.getSteamBlocked).mockReturnValueOnce(true)
    await call(IpcChannels.STEAM_OPEN_WORKSHOP, '7')
    expect(openExternal).toHaveBeenCalledWith('https://steamcommunity.com/sharedfiles/filedetails/?id=7')
    expect(steam.openWorkshopItemOverlay).not.toHaveBeenCalled()
  })

  it('answers the list lookups from the Steam service', async () => {
    spy(steam.getVotedUpItemIds).mockResolvedValue(['1'])
    spy(steam.getFavoriteItemIds).mockReturnValue(['2'])
    await expect(call(IpcChannels.STEAM_GET_VOTED_IDS)).resolves.toEqual(['1'])
    await expect(call(IpcChannels.STEAM_GET_FAVORITE_IDS)).resolves.toEqual(['2'])
    for (const channel of [IpcChannels.STEAM_IS_RUNNING, IpcChannels.STEAM_GET_DISLIKED_IDS, IpcChannels.STEAM_GET_FAVORITE_STATUS, IpcChannels.STEAM_GET_FAILED_VOTES]) {
      await call(channel)
    }
  })

  it('looks up one item by its id', async () => {
    await call(IpcChannels.STEAM_CHECK_VOTE, '12')
    await call(IpcChannels.STEAM_GET_AUTHOR_INFO, '765')
    expect(steam.refreshItemVote).toHaveBeenCalledWith(12n)
    expect(steam.getAuthorInfo).toHaveBeenCalledWith('765')
  })
})
