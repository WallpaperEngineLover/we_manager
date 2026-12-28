import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  steam: {
    getSubscribedItems: vi.fn<() => Promise<string[]>>(),
    downloadItem: vi.fn<(id: bigint) => Promise<boolean>>(),
    unsubscribeFromItem: vi.fn<(id: bigint) => Promise<void>>(() => Promise.resolve()),
    subscribeToItem: vi.fn<(id: bigint) => Promise<void>>(() => Promise.resolve())
  },
  library: {
    getWallpaper: vi.fn<(id: string) => unknown>(),
    updateWallpaper: vi.fn<(id: string, patch: unknown) => void>(),
    importWallpaperById: vi.fn<(id: string) => Promise<unknown>>(() => Promise.resolve(null)),
    readProjectJson: vi.fn<(dir: string) => unknown>()
  },
  backup: { exists: vi.fn<(p: string) => Promise<boolean>>() },
  verify: {
    settleRepairStash: vi.fn<(dir: string, stash: string) => Promise<boolean>>(() => Promise.resolve(false)),
    repairStashOf: (dir: string, id: string) => `${dir}.${id}.stash`,
    checkItem: vi.fn<(w: unknown) => Promise<{ problem: string | null; detail?: string }>>()
  },
  lock: { reportBlocked: vi.fn<(k: string, id: string) => void>() },
  isWallpaperEngineItem: vi.fn<(id: string) => Promise<boolean>>(),
  cancelPendingRemoval: vi.fn<(id: string) => void>(),
  removeLocalFiles: vi.fn<(dir: string) => Promise<void>>(() => Promise.resolve()),
  downloadStarts: vi.fn<(id: bigint, dir: string | null, ms: number) => Promise<boolean>>(),
  startDownloadPoll: vi.fn<(win: unknown, id: string, ms: number) => Promise<string>>(),
  subscribeAndDownload: vi.fn<(win: unknown, id: string) => Promise<string>>(() => Promise.resolve('started')),
  notify: vi.fn<(win: unknown, channel: string) => void>(),
  locked: { value: false },
  rename: vi.fn<(from: string, to: string) => Promise<void>>()
}))

vi.mock('fs', async (orig) => {
  const actual = await orig<typeof import('fs')>()
  return { ...actual, promises: { ...actual.promises, rename: m.rename } }
})
vi.mock('./steam.service', () => m.steam)
vi.mock('./library.service', () => m.library)
vi.mock('../utils/fsutil', () => m.backup)
vi.mock('./workshop-verify.service', () => m.verify)
vi.mock('./workshop-lock.service', () => m.lock)
vi.mock('./workshop.service', () => ({ isWallpaperEngineItem: m.isWallpaperEngineItem }))
vi.mock('./steam-unsubscribe', () => ({ cancelPendingRemoval: m.cancelPendingRemoval, removeLocalFiles: m.removeLocalFiles }))
vi.mock('./steam-download', () => ({
  downloadStarts: m.downloadStarts,
  startDownloadPoll: m.startDownloadPoll,
  subscribeAndDownload: m.subscribeAndDownload
}))
vi.mock('../utils/notifyWindow', () => ({ notifyWindow: m.notify }))
vi.mock('../utils/paths', () => ({ getWorkshopPath: () => '/ws' }))
vi.mock('../utils/workshopLockState', () => ({ isWorkshopLocked: () => m.locked.value }))
vi.mock('../i18n', () => ({ t: (k: string) => k }))

const repair = await import('./steam-repair')
const win = {} as never

beforeEach(() => {
  vi.clearAllMocks()
  m.locked.value = false
  repair.repairing.clear()
  m.steam.getSubscribedItems.mockResolvedValue(['7'])
  m.steam.downloadItem.mockResolvedValue(true)
  m.downloadStarts.mockResolvedValue(true)
  m.rename.mockResolvedValue(undefined)
  m.verify.settleRepairStash.mockResolvedValue(false)
  m.steam.downloadItem.mockResolvedValue(true)
  m.backup.exists.mockResolvedValue(true)
  m.library.getWallpaper.mockReturnValue({ id: '7', source: 'workshop', localPath: '/ws/7' })
  m.library.readProjectJson.mockReturnValue(null)
  m.verify.checkItem.mockResolvedValue({ problem: null })
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('repairItem', () => {
  it('refuses while the workshop folder is locked', async () => {
    m.locked.value = true
    await expect(repair.repairItem(win, '7')).rejects.toThrow('workshopLock.blockedRepair')
    expect(m.lock.reportBlocked).toHaveBeenCalledWith('repair', '7')
  })

  it('moves the copy aside, downloads again and checks the result', async () => {
    m.startDownloadPoll.mockResolvedValue('done')
    const started = await repair.repairItem(win, '7')
    await started!.done
    expect(m.rename).toHaveBeenCalledWith('/ws/7', '/ws/7.7.stash')
    expect(m.library.updateWallpaper).toHaveBeenCalledWith('7', { downloading: true, downloadFailed: false })
    expect(m.removeLocalFiles).toHaveBeenCalledWith('/ws/7.7.stash')
    expect(m.library.updateWallpaper).toHaveBeenCalledWith('7', { verifyProblem: undefined })
    expect(repair.repairing.has('7')).toBe(false)
  })

  it('ignores a second repair of the same item while one runs', async () => {
    let finish!: (result: string) => void
    m.startDownloadPoll.mockReturnValue(new Promise((r) => { finish = r }))
    const first = await repair.repairItem(win, '7')
    await expect(repair.repairItem(win, '7')).resolves.toBeNull()
    finish('done')
    await first!.done
  })

  it('records a problem that is still there after the download', async () => {
    m.startDownloadPoll.mockResolvedValue('done')
    m.verify.checkItem.mockResolvedValue({ problem: 'missingData', detail: 'x' })
    const started = await repair.repairItem(win, '7')
    await started!.done
    expect(m.library.updateWallpaper).toHaveBeenCalledWith('7', { verifyProblem: 'missingData' })
  })

  it('renews the subscription when the download does not start', async () => {
    m.downloadStarts.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    m.startDownloadPoll.mockResolvedValue('done')
    const started = await repair.repairItem(win, '7')
    await started!.done
    expect(m.steam.unsubscribeFromItem).toHaveBeenCalledWith(7n)
    expect(m.steam.subscribeToItem).toHaveBeenCalledWith(7n)
  })

  it('restores the old copy when nothing arrives', async () => {
    m.downloadStarts.mockResolvedValue(false)
    m.verify.settleRepairStash.mockResolvedValue(true)
    await expect(repair.repairItem(win, '7')).resolves.toBeNull()
    expect(m.library.importWallpaperById).toHaveBeenCalledWith('7')
    expect(m.library.updateWallpaper).toHaveBeenCalledWith('7', expect.objectContaining({ downloading: false }))
    expect(repair.repairing.has('7')).toBe(false)
  })

  it('marks the download as failed when there is no copy to bring back', async () => {
    m.downloadStarts.mockResolvedValue(false)
    await repair.repairItem(win, '7')
    expect(m.library.updateWallpaper).toHaveBeenCalledWith('7', { downloading: false, downloadFailed: true })
  })

  it('gives up and rethrows when Steam fails', async () => {
    m.steam.downloadItem.mockRejectedValue(new Error('steam down'))
    await expect(repair.repairItem(win, '7')).rejects.toThrow('steam down')
    expect(m.library.updateWallpaper).toHaveBeenCalledWith('7', { downloading: false, downloadFailed: true })
  })

  it('gives up when the download ends without success', async () => {
    m.startDownloadPoll.mockResolvedValue('failed')
    const started = await repair.repairItem(win, '7')
    await started!.done
    expect(m.library.updateWallpaper).toHaveBeenCalledWith('7', { downloading: false, downloadFailed: true })
  })

  it('subscribes again when renewing the subscription stopped half way, and says so when that fails too', async () => {
    m.downloadStarts.mockResolvedValue(false)
    m.steam.subscribeToItem.mockRejectedValueOnce(new Error('host exited'))
    await expect(repair.repairItem(win, '7')).rejects.toThrow('host exited')
    expect(m.steam.subscribeToItem).toHaveBeenCalledTimes(2)
    expect(m.library.updateWallpaper).not.toHaveBeenCalledWith('7', { subscribed: false })

    m.steam.subscribeToItem.mockRejectedValueOnce(new Error('host exited')).mockRejectedValueOnce(new Error('host exited'))
    await expect(repair.repairItem(win, '7')).rejects.toThrow('verify.repairUnsubscribed')
    expect(m.library.updateWallpaper).toHaveBeenLastCalledWith('7', { subscribed: false })
  })

  it('does not bring an item back that was unsubscribed during its repair', async () => {
    m.startDownloadPoll.mockResolvedValue('unsubscribed')
    const started = await repair.repairItem(win, '7')
    await started!.done
    expect(m.library.importWallpaperById).not.toHaveBeenCalled()
    expect(m.removeLocalFiles).toHaveBeenCalledWith('/ws/7.7.stash')
  })

  it('downloads an item without an entry only if it is subscribed', async () => {
    m.library.getWallpaper.mockReturnValue(undefined)
    m.steam.getSubscribedItems.mockResolvedValue([])
    await expect(repair.repairItem(win, '8')).rejects.toThrow(/not a workshop wallpaper/)
    expect(repair.repairing.has('8')).toBe(false)
  })

  it('fetches the base item of a preset with a missing dependency', async () => {
    m.library.getWallpaper.mockReturnValue({ id: '7', source: 'workshop', localPath: '/ws/7', verifyProblem: 'missingDependency' })
    m.library.readProjectJson.mockReturnValue({ dependency: '99' })
    m.isWallpaperEngineItem.mockResolvedValue(true)
    const started = await repair.repairItem(win, '7')
    await started!.done
    expect(m.subscribeAndDownload).toHaveBeenCalledWith(win, '99')
    expect(m.library.updateWallpaper).toHaveBeenCalledWith('7', { verifyProblem: undefined })
    expect(m.rename).not.toHaveBeenCalled()
  })

  it('does not subscribe to a dependency that is not a wallpaper', async () => {
    m.library.getWallpaper.mockReturnValue({ id: '7', source: 'workshop', localPath: '/ws/7', verifyProblem: 'missingDependency' })
    m.library.readProjectJson.mockReturnValue({ dependency: '99' })
    m.isWallpaperEngineItem.mockResolvedValue(false)
    await expect(repair.repairItem(win, '7')).rejects.toThrow(/not a Wallpaper Engine workshop item/)
    expect(m.subscribeAndDownload).not.toHaveBeenCalled()
  })
})
