import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { isTreeLocked, setTreeWritable } from '../utils/workshopLock'

let root = ''
let workshopPath = ''
let markedPath = ''
let enabled = true

const importById = vi.fn<(id: string) => Promise<unknown>>()

vi.mock('electron', () => ({ BrowserWindow: {} }))
vi.mock('./config.service', () => ({
  getWorkshopLockEnabled: () => enabled,
  setWorkshopLockEnabled: (on: boolean) => { enabled = on },
  getWorkshopLockedPath: () => markedPath,
  setWorkshopLockedPath: (folder: string) => { markedPath = folder },
  getSteamIdentity: () => 'wallpaper-engine'
}))
vi.mock('./steam.service', () => ({ isSteamRunning: () => false, getSubscribedItems: async () => [] }))
vi.mock('./library.service', () => ({
  getWallpaper: () => null,
  importWallpaperById: (id: string) => importById(id),
  importLocalWallpaper: async () => null
}))
vi.mock('./workshop-verify.service', () => ({ restoreRepairStashes: async () => {} }))
vi.mock('../utils/paths', () => ({ getWorkshopPath: () => workshopPath, getExtraLibraryRoots: () => [] }))
vi.mock('../i18n', () => ({ t: (key: string) => key }))

const win = { isDestroyed: () => false, webContents: { send: () => {} } } as never
const SETTLE = 1500
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

function addItem(dir: string, id: string): void {
  fs.mkdirSync(path.join(dir, id, 'assets'), { recursive: true })
  fs.writeFileSync(path.join(dir, id, 'project.json'), '{}')
  fs.writeFileSync(path.join(dir, id, 'assets', 'scene.pkg'), 'data')
}

function library(count: number): string {
  const dir = path.join(root, 'content')
  for (let i = 0; i < count; i++) addItem(dir, String(100000 + i))
  return dir
}

async function fresh(): Promise<{
  lockService: typeof import('./workshop-lock.service')
  watcher: typeof import('./watcher.service')
}> {
  vi.resetModules()
  const lockService = await import('./workshop-lock.service')
  const watcher = await import('./watcher.service')
  const { setMainWindow } = await import('../utils/notifyWindow')
  setMainWindow(win)
  vi.spyOn(globalThis, 'setInterval').mockReturnValue({ unref: () => {} } as never)
  return { lockService, watcher }
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'workshop-lock-scn-'))
  enabled = true
  importById.mockReset().mockImplementation(async (id) => ({ id }))
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(async () => {
  vi.restoreAllMocks()
  await setTreeWritable(root, true)
  fs.rmSync(root, { recursive: true, force: true })
})

describe.skipIf(process.getuid?.() === 0)('a big library with the watcher running', () => {
  it('locks, unlocks and locks again without importing anything', async () => {
    workshopPath = library(250)
    const { lockService, watcher } = await fresh()
    watcher.startWatcher()
    await lockService.initWorkshopLock()
    expect(lockService.getWorkshopLockState()).toMatchObject({ locked: true, error: null })
    await sleep(SETTLE)

    await lockService.unlockWorkshop()
    await sleep(SETTLE)
    expect(lockService.getWorkshopLockState().locked).toBe(false)

    await lockService.lockWorkshop()
    await sleep(SETTLE)
    expect(importById).not.toHaveBeenCalled()
    expect(lockService.getWorkshopLockState().busy).toBe(false)
  }, 60000)

  it('imports a folder Steam adds while the folder is unlocked, once', async () => {
    workshopPath = library(20)
    const { lockService, watcher } = await fresh()
    watcher.startWatcher()
    await lockService.initWorkshopLock()
    await lockService.unlockWorkshop()
    addItem(workshopPath, '777777')
    await sleep(SETTLE)
    expect(importById.mock.calls.map((c) => c[0])).toEqual(['777777'])
  })

  it('keeps Steam out while locked, and nothing new can appear', async () => {
    workshopPath = library(5)
    const { lockService, watcher } = await fresh()
    watcher.startWatcher()
    await lockService.initWorkshopLock()
    expect(() => fs.mkdirSync(path.join(workshopPath, '888888'))).toThrow(/EACCES/)
    await sleep(SETTLE)
    expect(importById).not.toHaveBeenCalled()
  })
})

describe.skipIf(process.getuid?.() === 0)('folders owned by someone else (root, after a sudo run)', () => {
  it('are skipped with a warning, the folder is still locked and unlocks cleanly', async () => {
    workshopPath = library(40)
    const real = fs.promises.chmod.bind(fs.promises)
    vi.spyOn(fs.promises, 'chmod').mockImplementation(async (target, mode) => {
      if (/\/1000(0[0-9]|1[0-5])$/.test(String(target))) throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' })
      return real(target, mode)
    })
    const { lockService } = await fresh()
    await lockService.initWorkshopLock()

    expect(lockService.getWorkshopLockState()).toMatchObject({ locked: true, error: 'workshopLock.partial', busy: false })
    expect(await isTreeLocked(workshopPath)).toBe(true)
    const skipped = vi.mocked(console.warn).mock.calls.filter((c) => String(c[0]).includes('[WorkshopLock] Skipped'))
    expect(skipped).toHaveLength(16)

    vi.mocked(fs.promises.chmod).mockRestore()
    await lockService.unlockWorkshop()
    expect(lockService.getWorkshopLockState()).toMatchObject({ locked: false, error: null })
    expect(await isTreeLocked(workshopPath)).toBe(false)
    fs.mkdirSync(path.join(workshopPath, '999999'))
  })
})

describe.skipIf(process.getuid?.() === 0)('quick or overlapping requests', () => {
  it('end locked when on, off, on arrive together', async () => {
    workshopPath = library(30)
    enabled = false
    const { lockService } = await fresh()
    await Promise.all([lockService.setLockEnabled(true), lockService.setLockEnabled(false), lockService.setLockEnabled(true)])
    expect(lockService.getWorkshopLockState()).toMatchObject({ enabled: true, locked: true, busy: false })
    expect(await isTreeLocked(workshopPath)).toBe(true)
  })

  it('end unlocked when off comes last', async () => {
    workshopPath = library(30)
    const { lockService } = await fresh()
    await lockService.initWorkshopLock()
    await Promise.all([lockService.setLockEnabled(false), lockService.setLockEnabled(true), lockService.setLockEnabled(false)])
    expect(lockService.getWorkshopLockState()).toMatchObject({ enabled: false, locked: false, busy: false })
    expect(await isTreeLocked(workshopPath)).toBe(false)
  })

  it('lock requests made together do the work once', async () => {
    workshopPath = library(30)
    const { lockService } = await fresh()
    const chmod = vi.spyOn(fs.promises, 'chmod')
    await Promise.all([lockService.lockWorkshop(), lockService.lockWorkshop(), lockService.lockWorkshop()])
    const afterFirstRound = chmod.mock.calls.length
    expect(afterFirstRound).toBe(1 + 30 * 4)
    expect(lockService.getWorkshopLockState().locked).toBe(true)
  })
})

describe.skipIf(process.getuid?.() === 0)('changing the workshop folder', () => {
  it('moves the lock from the old folder to the new one', async () => {
    const oldDir = path.join(root, 'old')
    const newDir = path.join(root, 'new')
    addItem(oldDir, '111')
    addItem(newDir, '222')
    workshopPath = oldDir
    const { lockService } = await fresh()
    await lockService.initWorkshopLock()
    expect(await isTreeLocked(oldDir)).toBe(true)

    workshopPath = newDir
    await lockService.onWorkshopPathChanged()
    expect(await isTreeLocked(newDir)).toBe(true)
    expect(await isTreeLocked(oldDir)).toBe(false)
    fs.mkdirSync(path.join(oldDir, '333'))
    expect(() => fs.mkdirSync(path.join(newDir, '333'))).toThrow(/EACCES/)
  })

  it('unlocks a folder locked before the settings were reset once it is chosen again', async () => {
    const dir = path.join(root, 'games')
    addItem(dir, '111')
    workshopPath = dir
    await (await fresh()).lockService.initWorkshopLock()
    enabled = false
    workshopPath = path.join(root, 'default')
    const { lockService } = await fresh()
    await lockService.initWorkshopLock()
    expect(await isTreeLocked(dir)).toBe(true)
    workshopPath = dir
    await lockService.onWorkshopPathChanged()
    expect(await isTreeLocked(dir)).toBe(false)
  })

  it('unlocks the old folder when the lock option is off by then', async () => {
    const oldDir = path.join(root, 'old')
    addItem(oldDir, '111')
    workshopPath = oldDir
    const { lockService } = await fresh()
    await lockService.initWorkshopLock()
    enabled = false
    workshopPath = path.join(root, 'elsewhere')
    await lockService.onWorkshopPathChanged()
    expect(await isTreeLocked(oldDir)).toBe(false)
    expect(lockService.getWorkshopLockState().locked).toBe(false)
  })
})
