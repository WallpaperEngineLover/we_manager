import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  steam: {
    ITEM_STATE_INSTALLED: 4,
    ITEM_STATE_NEEDS_UPDATE: 8,
    ITEM_STATE_DOWNLOADING: 16,
    ITEM_STATE_DOWNLOAD_PENDING: 32,
    fetchItemState: vi.fn<(id: bigint) => Promise<number>>(),
    getDownloadInfo: vi.fn<(id: bigint) => Promise<unknown>>(),
    isSteamAllowed: vi.fn<() => boolean>(() => true),
    subscribeToItem: vi.fn<(id: bigint) => Promise<void>>(() => Promise.resolve()),
    downloadItem: vi.fn<(id: bigint) => Promise<boolean>>(() => Promise.resolve(true)),
    isItemDownloading: vi.fn<(id: bigint) => Promise<boolean>>()
  },
  library: {
    getWallpaper: vi.fn<(id: string) => unknown>(),
    updateWallpaper: vi.fn<(id: string, patch: unknown) => void>(),
    importWallpaperById: vi.fn<(id: string) => Promise<unknown>>(),
    readProjectJson: vi.fn<(dir: string) => unknown>()
  },
  backup: { exists: vi.fn<(p: string) => Promise<boolean>>() },
  lock: { dropBlocked: vi.fn<(kind: string, id: string) => void>(), reportBlocked: vi.fn<(kind: string, id: string) => void>() },
  locked: { value: false },
  cancelPendingRemoval: vi.fn<(id: string) => void>(),
  notify: vi.fn<(win: unknown, channel: string, payload: unknown) => void>()
}))

vi.mock('timers/promises', () => ({ setTimeout: () => Promise.resolve() }))
vi.mock('./steam.service', () => m.steam)
vi.mock('./library.service', () => m.library)
vi.mock('../utils/fsutil', () => m.backup)
vi.mock('./workshop-lock.service', () => m.lock)
vi.mock('./steam-unsubscribe', () => ({ cancelPendingRemoval: m.cancelPendingRemoval }))
vi.mock('../utils/workshopLockState', () => ({ isWorkshopLocked: () => m.locked.value }))
vi.mock('../utils/notifyWindow', () => ({ notifyWindow: m.notify }))

const dl = await import('./steam-download')

const win = { isDestroyed: () => false } as never

beforeEach(() => {
  vi.clearAllMocks()
  vi.useRealTimers()
  m.locked.value = false
  m.steam.isSteamAllowed.mockReturnValue(true)
  m.steam.getDownloadInfo.mockResolvedValue(null)
})

describe('startDownloadPoll', () => {
  it('imports the item once Steam says it is installed', async () => {
    vi.useFakeTimers()
    m.steam.fetchItemState.mockResolvedValue(4)
    m.library.importWallpaperById.mockResolvedValue({ localPath: '/w/1' })
    m.library.readProjectJson.mockReturnValue({})
    const result = dl.startDownloadPoll(win, '1', 10)
    await vi.advanceTimersByTimeAsync(20)
    await expect(result).resolves.toBe('done')
    expect(m.notify).toHaveBeenCalledWith(win, expect.any(String), expect.objectContaining({ itemId: '1', status: 'completed', percentage: 100 }))
  })

  it('reports an error when the import finds nothing usable', async () => {
    vi.useFakeTimers()
    m.steam.fetchItemState.mockResolvedValue(4)
    m.library.importWallpaperById.mockRejectedValue(new Error('boom'))
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const result = dl.startDownloadPoll(win, '2', 10)
    await vi.advanceTimersByTimeAsync(20)
    await expect(result).resolves.toBe('failed')
    expect(m.notify).toHaveBeenCalledWith(win, expect.any(String), expect.objectContaining({ status: 'error' }))
  })

  it('shows progress while the item downloads and marks the entry as downloading', async () => {
    vi.useFakeTimers()
    m.steam.fetchItemState.mockResolvedValue(16)
    m.steam.getDownloadInfo.mockResolvedValue({ itemId: '3', bytesDownloaded: 5, bytesTotal: 10, percentage: 50, status: 'downloading' })
    m.library.getWallpaper.mockReturnValue({ source: 'workshop', downloading: false })
    void dl.startDownloadPoll(win, '3', 10)
    await vi.advanceTimersByTimeAsync(15)
    expect(m.notify).toHaveBeenCalledWith(win, expect.any(String), expect.objectContaining({ percentage: 50 }))
    expect(m.library.updateWallpaper).toHaveBeenCalledWith('3', { downloading: true })
    expect(dl.downloadsRunning()).toBe(true)
    m.steam.fetchItemState.mockResolvedValue(4)
    m.library.importWallpaperById.mockResolvedValue(null)
    await vi.advanceTimersByTimeAsync(30)
  })

  it('also reports a download whose percentage stays the same', async () => {
    vi.useFakeTimers()
    m.steam.fetchItemState.mockResolvedValue(16)
    const info = { itemId: '6', bytesDownloaded: 10, bytesTotal: 1000, percentage: 1, status: 'downloading' }
    m.steam.getDownloadInfo.mockResolvedValue(info)
    void dl.startDownloadPoll(win, '6', 10)
    await vi.advanceTimersByTimeAsync(25)
    expect(m.notify).toHaveBeenCalledTimes(1)
    m.steam.getDownloadInfo.mockResolvedValue({ ...info, bytesDownloaded: 14 })
    await vi.advanceTimersByTimeAsync(20)
    expect(m.notify).toHaveBeenCalledTimes(2)
    m.steam.fetchItemState.mockResolvedValue(4)
    m.library.importWallpaperById.mockResolvedValue(null)
    await vi.advanceTimersByTimeAsync(30)
  })

  it('stops polling when the window is gone', async () => {
    vi.useFakeTimers()
    const result = dl.startDownloadPoll({ isDestroyed: () => true } as never, '4', 10)
    await vi.advanceTimersByTimeAsync(20)
    await expect(result).resolves.toBe('failed')
    expect(m.steam.fetchItemState).not.toHaveBeenCalled()
  })

  it('ends when Steam leaves an item without its files, also while it still answers for the download', async () => {
    vi.useFakeTimers()
    m.steam.fetchItemState.mockResolvedValue(9)
    m.steam.getDownloadInfo.mockResolvedValue({ itemId: '7', bytesDownloaded: 5, bytesTotal: 10, percentage: 50, status: 'downloading' })
    m.library.importWallpaperById.mockResolvedValue({ downloadFailed: true })
    const settled = vi.fn<(result: string) => void>()
    void dl.startDownloadPoll(win, '7', 1000).then(settled)
    await vi.advanceTimersByTimeAsync(50_000)
    expect(settled).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(15_000)
    expect(settled).toHaveBeenCalledWith('failed')
  })

  it('does not call an update done that Steam gave up on, though the old files are there', async () => {
    vi.useFakeTimers()
    m.steam.fetchItemState.mockResolvedValue(4 | 8 | 1)
    m.steam.getDownloadInfo.mockResolvedValue({ itemId: '9', bytesDownloaded: 5, bytesTotal: 10, percentage: 50, status: 'downloading' })
    m.library.importWallpaperById.mockResolvedValue({ localPath: '/w/9' })
    m.library.readProjectJson.mockReturnValue({})
    const result = dl.startDownloadPoll(win, '9', 1000)
    await vi.advanceTimersByTimeAsync(65_000)
    await expect(result).resolves.toBe('failed')
    expect(m.notify).toHaveBeenLastCalledWith(win, expect.any(String), expect.objectContaining({ itemId: '9', status: 'error' }))
  })

  it('does not import an item that is unsubscribed meanwhile', async () => {
    vi.useFakeTimers()
    m.steam.fetchItemState.mockResolvedValue(16)
    const result = dl.startDownloadPoll(win, '8', 10)
    await vi.advanceTimersByTimeAsync(15)
    m.steam.fetchItemState.mockResolvedValue(0)
    dl.stopDownloadPolls('8')
    await vi.advanceTimersByTimeAsync(50)
    await expect(result).resolves.toBe('unsubscribed')
    expect(m.library.importWallpaperById).not.toHaveBeenCalled()
    expect(m.notify).toHaveBeenLastCalledWith(win, expect.any(String), expect.objectContaining({ status: 'error' }))
  })

  it('waits while Steam may not be used', async () => {
    vi.useFakeTimers()
    m.steam.isSteamAllowed.mockReturnValue(false)
    void dl.startDownloadPoll(win, '5', 10)
    await vi.advanceTimersByTimeAsync(50)
    expect(m.steam.fetchItemState).not.toHaveBeenCalled()
  })
})

describe('subscribeAndDownload', () => {
  it('subscribes and starts the download', async () => {
    vi.useFakeTimers()
    m.steam.fetchItemState.mockResolvedValue(16)
    await expect(dl.subscribeAndDownload(win, '10')).resolves.toBe('started')
    expect(m.cancelPendingRemoval).toHaveBeenCalledWith('10')
    expect(m.steam.subscribeToItem).toHaveBeenCalledWith(10n)
    expect(m.steam.downloadItem).toHaveBeenCalledWith(10n)
  })

  it('does not download into a locked workshop folder', async () => {
    m.locked.value = true
    m.library.getWallpaper.mockReturnValue({ source: 'workshop', subscribed: false })
    await expect(dl.subscribeAndDownload(win, '11')).resolves.toBe('locked')
    expect(m.library.updateWallpaper).toHaveBeenCalledWith('11', { subscribed: true })
    expect(m.lock.reportBlocked).toHaveBeenCalledWith('subscribe', '11')
    expect(m.steam.downloadItem).not.toHaveBeenCalled()
  })

  it('reports an item that is already installed under the lock', async () => {
    m.locked.value = true
    m.library.getWallpaper.mockReturnValue({ source: 'workshop', subscribed: true, localPath: '/w/12' })
    m.backup.exists.mockResolvedValue(true)
    await expect(dl.subscribeAndDownload(win, '12')).resolves.toBe('installed')
    expect(m.lock.dropBlocked).toHaveBeenCalledWith('unsubscribe', '12')
  })
})

describe('downloadStarts', () => {
  it('is true as soon as Steam is downloading', async () => {
    m.steam.isItemDownloading.mockResolvedValue(true)
    await expect(dl.downloadStarts(1n, null, 1000)).resolves.toBe(true)
  })

  it('is true when the old folder is still there', async () => {
    m.steam.isItemDownloading.mockResolvedValue(false)
    m.backup.exists.mockResolvedValue(true)
    await expect(dl.downloadStarts(1n, '/old', 1000)).resolves.toBe(true)
  })

  it('gives up after the timeout', async () => {
    m.steam.isItemDownloading.mockResolvedValue(false)
    await expect(dl.downloadStarts(1n, null, 0)).resolves.toBe(false)
  })
})
