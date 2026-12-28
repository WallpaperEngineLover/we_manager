import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  steam: { getSubscribedItems: vi.fn<() => Promise<string[]>>() },
  library: { updateWallpaper: vi.fn<(id: string, patch: unknown) => void>(), deleteWallpaper: vi.fn<(id: string) => void>() },
  backup: {
    resolveBackupDir: vi.fn<(w: unknown) => string | null>(),
    hasBackupFiles: vi.fn<(dir: string | null) => Promise<boolean>>(),
    previewInBackup: vi.fn<(w: unknown, dir: string) => Promise<string | undefined>>()
  },
  removeDir: vi.fn<(dir: string) => Promise<void>>(() => Promise.resolve()),
  locked: { value: false },
  exists: { value: false }
}))

vi.mock('timers/promises', () => ({ setTimeout: () => Promise.resolve() }))
vi.mock('fs', async (orig) => ({ ...(await orig<typeof import('fs')>()), existsSync: () => m.exists.value }))
vi.mock('./steam.service', () => m.steam)
vi.mock('./library.service', () => m.library)
vi.mock('./backup.service', () => m.backup)
vi.mock('../utils/workshopLockState', () => ({
  isInLockedWorkshop: () => m.locked.value,
  removeWallpaperDir: m.removeDir,
  WorkshopLockedError: class WorkshopLockedError extends Error {}
}))

const un = await import('./steam-unsubscribe')
const { WorkshopLockedError } = await import('../utils/workshopLockState')

beforeEach(() => {
  vi.clearAllMocks()
  m.locked.value = false
  m.exists.value = false
  m.steam.getSubscribedItems.mockResolvedValue([])
  m.backup.hasBackupFiles.mockResolvedValue(false)
  m.backup.resolveBackupDir.mockReturnValue(null)
})

describe('removeLocalFiles', () => {
  it('swallows a failing removal', async () => {
    m.removeDir.mockRejectedValueOnce(new Error('busy'))
    await expect(un.removeLocalFiles('/w/1')).resolves.toBeUndefined()
  })
})

describe('finishUnsubscribe', () => {
  it('deletes the entry when there is no backup', async () => {
    await un.finishUnsubscribe('1', { localPath: '/w/1' } as never)
    expect(m.removeDir).toHaveBeenCalledWith('/w/1')
    expect(m.library.deleteWallpaper).toHaveBeenCalledWith('1')
  })

  it('turns the entry into a backup entry when the backup holds files', async () => {
    m.backup.resolveBackupDir.mockReturnValue('/b/1')
    m.backup.hasBackupFiles.mockResolvedValue(true)
    m.backup.previewInBackup.mockResolvedValue('/b/1/p.png')
    await un.finishUnsubscribe('1', { backedUp: true, localPath: '/w/1' } as never)
    expect(m.library.updateWallpaper).toHaveBeenCalledWith('1', expect.objectContaining({
      source: 'backup', localPath: '/b/1', previewLocal: '/b/1/p.png', backupDir: '/b/1', subscribed: false
    }))
    expect(m.library.deleteWallpaper).not.toHaveBeenCalled()
  })

  it('drops the entry when the backup is missing', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wem-unsub-'))
    fs.mkdirSync(path.join(root, 'other'))
    m.backup.resolveBackupDir.mockReturnValue(path.join(root, '1'))
    await un.finishUnsubscribe('1', { backedUp: true } as never)
    expect(m.library.deleteWallpaper).toHaveBeenCalledWith('1')
  })

  it('leaves the entry to a backup on an unplugged drive', async () => {
    m.backup.resolveBackupDir.mockReturnValue('/unplugged-wem-test/1')
    await un.finishUnsubscribe('1', { backedUp: true, localPath: '/w/1' } as never)
    expect(m.library.updateWallpaper).toHaveBeenCalledWith('1', expect.objectContaining({ source: 'backup', localPath: '/unplugged-wem-test/1' }))
    expect(m.library.deleteWallpaper).not.toHaveBeenCalled()
  })

  it('does not delete a folder that is its own backup', async () => {
    m.backup.resolveBackupDir.mockReturnValue('/w/1')
    m.backup.hasBackupFiles.mockResolvedValue(true)
    await un.finishUnsubscribe('1', { backedUp: true, localPath: '/w/1' } as never)
    expect(m.removeDir).not.toHaveBeenCalled()
  })

  it('still cleans up an unknown wallpaper', async () => {
    await un.finishUnsubscribe('9', null)
    expect(m.library.deleteWallpaper).toHaveBeenCalledWith('9')
  })

  it('keeps removing until Steam no longer holds the folder', async () => {
    await un.finishUnsubscribe('2', { localPath: '/w/2' } as never)
    await new Promise((r) => setTimeout(r, 20))
    expect(m.removeDir.mock.calls.length).toBeGreaterThanOrEqual(2)
  })

  it('does not touch a locked workshop folder after the first removal', async () => {
    m.locked.value = true
    await un.finishUnsubscribe('3', { localPath: '/w/3' } as never)
    await new Promise((r) => setTimeout(r, 10))
    expect(m.removeDir).toHaveBeenCalledTimes(1)
  })

  it('leaves the entry alone and reports it when the folder is locked', async () => {
    m.removeDir.mockRejectedValueOnce(new WorkshopLockedError('locked'))
    await expect(un.finishUnsubscribe('5', { localPath: '/w/5' } as never)).rejects.toBeInstanceOf(WorkshopLockedError)
    expect(m.library.deleteWallpaper).not.toHaveBeenCalled()
    expect(m.library.updateWallpaper).not.toHaveBeenCalled()
  })

  it('goes on when the removal fails for another reason', async () => {
    m.removeDir.mockRejectedValueOnce(new Error('busy'))
    await un.finishUnsubscribe('6', { localPath: '/w/6' } as never)
    expect(m.library.deleteWallpaper).toHaveBeenCalledWith('6')
  })

  it('stops the follow-up removal when the item is subscribed again', async () => {
    m.steam.getSubscribedItems.mockResolvedValue(['4'])
    m.exists.value = true
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await un.finishUnsubscribe('4', { localPath: '/w/4' } as never)
    un.cancelPendingRemoval('4')
    await new Promise((r) => setTimeout(r, 10))
    expect(m.removeDir).toHaveBeenCalledTimes(1)
  })
})
