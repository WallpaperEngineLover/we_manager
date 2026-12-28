import { beforeEach, describe, expect, it, vi } from 'vitest'
import { IpcChannels } from '@shared/ipc-channels'

type Handler = (...args: unknown[]) => Promise<unknown>
const handlers = new Map<string, Handler>()

const ask = vi.hoisted(() => vi.fn<(win: unknown, options: { message: string; defaultId: number; cancelId: number; buttons: string[] }) => Promise<{ response: number }>>())

vi.mock('electron', () => ({ ipcMain: { handle: (c: string, fn: Handler) => handlers.set(c, fn) }, BrowserWindow: {}, dialog: { showMessageBox: ask } }))
vi.mock('../i18n', () => ({ t: (key: string) => key }))
vi.mock('../services/backup.service', async () => (await import('../test-utils/autoMock')).auto({ BackupDriveMissingError: class extends Error {} }))
vi.mock('../services/library.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/steam.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/config.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/workshop-lock.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../utils/workshopLockState', async () => (await import('../test-utils/autoMock')).auto({ WorkshopLockedError: class extends Error {} }))

const { spy } = await import('../test-utils/autoMock')
const backup = await import('../services/backup.service')
const library = await import('../services/library.service')
const steam = await import('../services/steam.service')
const config = await import('../services/config.service')
const lock = await import('../services/workshop-lock.service')
const lockState = await import('../utils/workshopLockState')
const { registerBackupHandlers } = await import('./backup.handlers')

const win = {} as never
registerBackupHandlers(win)
const call = async (channel: string, ...args: unknown[]) => handlers.get(channel)!({}, ...args)

const wallpaper = { id: '5', source: 'workshop', localPath: '/ws/5', title: 'W' }

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  spy(library.getWallpaper).mockReturnValue(wallpaper)
  spy(backup.hasBackupFiles).mockResolvedValue(true)
  spy(backup.resolveBackupDir).mockReturnValue(null)
  spy(backup.backupWallpaper).mockResolvedValue('/b/5')
  spy(backup.presetsUsing).mockResolvedValue([])
  spy(backup.presetsFirst).mockImplementation((ids: string[]) => ids)
  spy(config.getAutoUnsubscribeAfterBackup).mockReturnValue(false)
  spy(lockState.removeWallpaperDir).mockResolvedValue(undefined)
  spy(steam.unsubscribeFromItem).mockResolvedValue(undefined)
})

describe('BACKUP_ITEM', () => {
  it('copies the files and records the backup', async () => {
    await expect(call(IpcChannels.BACKUP_ITEM, '5')).resolves.toEqual({ ok: true, alreadyBackedUp: false, unsubscribed: false })
    expect(backup.backupWallpaper).toHaveBeenCalledWith('5', '/ws/5', win)
    expect(library.updateWallpaper).toHaveBeenCalledWith('5', { backedUp: true, backupDir: '/b/5', backupOutdated: false })
  })

  it('does not copy again when the backup already matches', async () => {
    spy(backup.resolveBackupDir).mockReturnValue('/b/5')
    spy(backup.backupMatchesSource).mockResolvedValue(true)
    await expect(call(IpcChannels.BACKUP_ITEM, '5')).resolves.toMatchObject({ alreadyBackedUp: true })
    expect(backup.backupWallpaper).not.toHaveBeenCalled()
  })

  it.each([
    ['not in the library', () => spy(library.getWallpaper).mockReturnValue(undefined), /not in the library/],
    ['not a workshop item', () => spy(library.getWallpaper).mockReturnValue({ ...wallpaper, source: 'local' }), /not a workshop/],
    ['still downloading', () => spy(library.getWallpaper).mockReturnValue({ ...wallpaper, downloading: true }), /still downloading/],
    ['without files', () => spy(backup.hasBackupFiles).mockResolvedValue(false), /no complete local files/]
  ])('refuses an item that is %s', async (_name, arrange, message) => {
    arrange()
    await expect(call(IpcChannels.BACKUP_ITEM, '5')).rejects.toThrow(message)
  })

  it('refuses a second backup of the same item at the same time', async () => {
    let release!: (dir: string) => void
    spy(backup.backupWallpaper).mockReturnValue(new Promise((r) => { release = r }))
    const first = call(IpcChannels.BACKUP_ITEM, '5')
    await new Promise((r) => setTimeout(r, 0))
    await expect(call(IpcChannels.BACKUP_ITEM, '5')).rejects.toThrow(/already being backed up/)
    release('/b/5')
    await first
  })

  describe('with automatic unsubscribing', () => {
    beforeEach(() => {
      spy(config.getAutoUnsubscribeAfterBackup).mockReturnValue(true)
      spy(backup.previewInBackup).mockResolvedValue('/b/5/p.png')
    })

    it('unsubscribes, moves the entry to the backup and removes the original', async () => {
      await expect(call(IpcChannels.BACKUP_ITEM, '5')).resolves.toMatchObject({ unsubscribed: true })
      expect(steam.unsubscribeFromItem).toHaveBeenCalledWith(5n)
      expect(library.updateWallpaper).toHaveBeenCalledWith('5', expect.objectContaining({ source: 'backup', localPath: '/b/5', subscribed: false }))
      expect(lockState.removeWallpaperDir).toHaveBeenCalledWith('/ws/5')
    })

    it('keeps the folder and reports it when the workshop is locked', async () => {
      spy(lockState.removeWallpaperDir).mockRejectedValue(new lockState.WorkshopLockedError('locked'))
      await expect(call(IpcChannels.BACKUP_ITEM, '5')).resolves.toMatchObject({ unsubscribed: true })
      expect(lock.reportBlocked).toHaveBeenCalledWith('unsubscribe', '5')
    })

    it('does not unsubscribe when the copy is gone', async () => {
      spy(backup.hasBackupFiles).mockResolvedValueOnce(true).mockResolvedValueOnce(false)
      await expect(call(IpcChannels.BACKUP_ITEM, '5')).rejects.toThrow(/missing after copying/)
      expect(steam.unsubscribeFromItem).not.toHaveBeenCalled()
    })

    it('stays subscribed to the base of a preset', async () => {
      spy(backup.presetsUsing).mockResolvedValue(['Preset'])
      await expect(call(IpcChannels.BACKUP_ITEM, '5')).resolves.toMatchObject({ ok: true, unsubscribed: false })
      expect(steam.unsubscribeFromItem).not.toHaveBeenCalled()
    })

    it('does not take the wallpaper itself for its backup', async () => {
      spy(backup.resolveBackupDir).mockReturnValue('/ws/5')
      spy(backup.backupMatchesSource).mockResolvedValue(true)
      await expect(call(IpcChannels.BACKUP_ITEM, '5')).rejects.toThrow(/already lives/)
      expect(steam.unsubscribeFromItem).not.toHaveBeenCalled()
    })

    it('ignores a folder that cannot be removed', async () => {
      spy(lockState.removeWallpaperDir).mockRejectedValue(new Error('busy'))
      await expect(call(IpcChannels.BACKUP_ITEM, '5')).resolves.toMatchObject({ unsubscribed: true })
    })
  })
})

describe('BACKUP_SELECTION', () => {
  it('counts what happened to each item', async () => {
    spy(library.getWallpaper).mockImplementation((id: string) => (id === 'bad' ? undefined : { ...wallpaper, id }))
    spy(backup.resolveBackupDir).mockImplementation((w: { id: string }) => (w.id === '6' ? '/b/6' : null))
    spy(backup.backupMatchesSource).mockResolvedValue(true)
    await expect(call(IpcChannels.BACKUP_SELECTION, ['5', '6', 'bad'])).resolves.toEqual({ backedUp: 1, alreadyBackedUp: 1, failed: 1, unsubscribed: 0, reason: 'Wallpaper bad is not in the library' })
  })

  it('takes the presets before their base, whose unsubscribing they would hold back', async () => {
    spy(backup.presetsFirst).mockReturnValue(['preset', 'base'])
    spy(library.getWallpaper).mockImplementation((id: string) => ({ ...wallpaper, id }))
    await call(IpcChannels.BACKUP_SELECTION, ['base', 'preset'])
    expect(spy(backup.backupWallpaper).mock.calls.map(([id]) => id)).toEqual(['preset', 'base'])
  })
})

describe('BACKUP_SCAN and BACKUP_REMOVE', () => {
  it('scans and then checks for outdated backups', async () => {
    spy(backup.scanBackupFolder).mockResolvedValue({ imported: 2 })
    await expect(call(IpcChannels.BACKUP_SCAN)).resolves.toEqual({ imported: 2 })
    expect(backup.checkOutdatedBackups).toHaveBeenCalled()
  })

  it('removes backups and lists the folders it had to keep', async () => {
    spy(backup.removeBackup).mockImplementation(async (id: string) => {
      if (id === 'x') throw new Error('nope')
      return { keptDir: id === 'a' ? '/kept' : null }
    })
    await expect(call(IpcChannels.BACKUP_REMOVE, ['a', 'b', 'x'])).resolves.toEqual({ removed: 2, failed: 1, keptDirs: ['/kept'], reason: 'nope' })
    expect(ask).not.toHaveBeenCalled()
  })

  describe('with the drive of the backups gone', () => {
    beforeEach(() => {
      spy(backup.removeBackup).mockImplementation(async (id: string, entryOnly?: boolean) => {
        if (id !== 'here' && !entryOnly) throw new backup.BackupDriveMissingError('drive missing')
        return { keptDir: null }
      })
    })

    it('keeps the entries unless told otherwise', async () => {
      ask.mockResolvedValue({ response: 0 })
      await expect(call(IpcChannels.BACKUP_REMOVE, ['here', 'a', 'b'])).resolves.toEqual({ removed: 1, failed: 2, keptDirs: [], reason: 'drive missing' })
      expect(ask).toHaveBeenCalledTimes(1)
      const [, options] = ask.mock.calls[0]
      expect(options).toMatchObject({ message: 'drive missing', defaultId: 0, cancelId: 0 })
      expect(options.buttons[0]).toBe('backup.forgetKeep')
      expect(backup.removeBackup).not.toHaveBeenCalledWith(expect.anything(), true)
    })

    it('drops only the entries after a yes', async () => {
      ask.mockResolvedValue({ response: 1 })
      await expect(call(IpcChannels.BACKUP_REMOVE, ['here', 'a', 'b'])).resolves.toEqual({ removed: 3, failed: 0, keptDirs: [], reason: undefined })
      expect(spy(backup.removeBackup).mock.calls.filter(([, entryOnly]) => entryOnly)).toEqual([['a', true], ['b', true]])
    })
  })
})
