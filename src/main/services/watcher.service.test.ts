import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { IpcChannels } from '@shared/ipc-channels'
import { setTreeWritable } from '../utils/workshopLock'

let root = ''
let workshop = ''
let extraRoots: string[] = []

const importById = vi.fn<(id: string) => Promise<unknown>>()
const importLocal = vi.fn<(dir: string) => Promise<unknown>>()
const sent: { channel: string; payload: unknown }[] = []

vi.mock('electron', () => ({ BrowserWindow: {} }))
vi.mock('../utils/paths', () => ({
  getWorkshopPath: () => workshop,
  getExtraLibraryRoots: () => extraRoots
}))
vi.mock('./library.service', () => ({
  importWallpaperById: (id: string) => importById(id),
  importLocalWallpaper: (dir: string) => importLocal(dir)
}))

const win = {
  isDestroyed: () => false,
  webContents: { send: (channel: string, payload: unknown) => sent.push({ channel, payload }) }
} as never

const SETTLE = 1500
const WAIT = { timeout: 4000, interval: 50 }
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

function addItem(dir: string, id: string): void {
  fs.mkdirSync(path.join(dir, id, 'assets'), { recursive: true })
  fs.writeFileSync(path.join(dir, id, 'project.json'), '{}')
  fs.writeFileSync(path.join(dir, id, 'assets', 'scene.pkg'), 'data')
}

// timestamps come from a coarse kernel clock: a folder made in the same instant as the watcher's start looks newer
const OLDER_THAN_START_MS = 30

async function start(): Promise<void> {
  await sleep(OLDER_THAN_START_MS)
  vi.resetModules()
  const watcher = await import('./watcher.service')
  const { setMainWindow } = await import('../utils/notifyWindow')
  setMainWindow(win)
  watcher.startWatcher()
  // and the other way round: a folder made right after the start must not look older than it
  await sleep(OLDER_THAN_START_MS)
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'watcher-'))
  workshop = path.join(root, 'content')
  fs.mkdirSync(workshop)
  extraRoots = []
  sent.length = 0
  importById.mockReset().mockImplementation(async (id) => ({ id }))
  importLocal.mockReset().mockImplementation(async (dir) => ({ id: path.basename(dir) }))
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(async () => {
  vi.restoreAllMocks()
  await setTreeWritable(root, true)
  fs.rmSync(root, { recursive: true, force: true })
})

describe('the workshop folder watcher', () => {
  it('does not import the folders that were already there at start', async () => {
    for (const id of ['111', '222', '333']) addItem(workshop, id)
    await start()
    await sleep(SETTLE)
    expect(importById).not.toHaveBeenCalled()
  })

  it('tries a folder again when the first import found no wallpaper in it yet', async () => {
    importById.mockReset().mockResolvedValueOnce(null).mockImplementation(async (id) => ({ id }))
    await start()
    addItem(workshop, '555')
    await vi.waitFor(() => { expect(importById).toHaveBeenCalledTimes(1) }, WAIT)
    expect(sent).toHaveLength(0)

    // the end of a copy changes the folder's attributes, which is reported as one more rename
    fs.chmodSync(path.join(workshop, '555'), 0o700)
    await vi.waitFor(() => { expect(importById).toHaveBeenCalledTimes(2) }, WAIT)
    expect(sent).toHaveLength(1)
  })

  it('imports a new item folder once and tells the window', async () => {
    await start()
    addItem(workshop, '444')
    await sleep(SETTLE)
    expect(importById).toHaveBeenCalledTimes(1)
    expect(importById).toHaveBeenCalledWith('444')
    expect(sent).toHaveLength(1)
    expect(sent[0].channel).toBe(IpcChannels.EVENT_LIBRARY_CHANGED)
  })

  it('does not take locking or unlocking for new wallpapers (chmod shows up as a rename)', async () => {
    for (let i = 0; i < 300; i++) addItem(workshop, String(1000 + i))
    await start()
    const locked = await setTreeWritable(workshop, false)
    await sleep(SETTLE)
    const unlocked = await setTreeWritable(workshop, true)
    await sleep(SETTLE)
    expect(locked.changed).toBeGreaterThan(300)
    expect(unlocked.changed).toBe(locked.changed)
    expect(importById).not.toHaveBeenCalled()
    expect(sent).toEqual([])
  }, 30000)

  it('still imports a really new folder after a lock and unlock', async () => {
    addItem(workshop, '111')
    await start()
    await setTreeWritable(workshop, false)
    await setTreeWritable(workshop, true)
    addItem(workshop, '555')
    await sleep(SETTLE)
    expect(importById.mock.calls.map((c) => c[0])).toEqual(['555'])
  })

  it('counts several events for one folder once', async () => {
    await start()
    addItem(workshop, '666')
    fs.chmodSync(path.join(workshop, '666'), 0o700)
    fs.chmodSync(path.join(workshop, '666'), 0o755)
    await sleep(SETTLE)
    expect(importById).toHaveBeenCalledTimes(1)
  })

  it('ignores dot folders (repair stashes) and plain files', async () => {
    await start()
    fs.mkdirSync(path.join(workshop, '.reverify-777'))
    fs.writeFileSync(path.join(workshop, '888'), 'not a folder')
    await sleep(SETTLE)
    expect(importById).not.toHaveBeenCalled()
  })

  it('imports a folder that is removed and comes back later', async () => {
    addItem(workshop, '111')
    await start()
    fs.renameSync(path.join(workshop, '111'), path.join(workshop, '.reverify-111'))
    await sleep(SETTLE)
    expect(importById).not.toHaveBeenCalled()
    fs.renameSync(path.join(workshop, '.reverify-111'), path.join(workshop, '111'))
    await vi.waitFor(() => { expect(importById.mock.calls.map((c) => c[0])).toEqual(['111']) }, WAIT)
  })

  it('imports a folder that was replaced by a new one within the second', async () => {
    addItem(workshop, '111')
    await start()
    fs.rmSync(path.join(workshop, '111'), { recursive: true })
    await sleep(50)
    addItem(workshop, '111')
    await sleep(SETTLE)
    expect(importById.mock.calls.map((c) => c[0])).toEqual(['111'])
  })

  it('tries a folder again when its import failed', async () => {
    importById.mockRejectedValueOnce(new Error('Steam did not answer'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await start()
    addItem(workshop, '222')
    await vi.waitFor(() => { expect(importById).toHaveBeenCalledTimes(1) }, WAIT)
    fs.chmodSync(path.join(workshop, '222'), 0o700)
    await vi.waitFor(() => { expect(importById).toHaveBeenCalledTimes(2) }, WAIT)
  })

  it('skips a folder that is gone again before the second is over', async () => {
    await start()
    addItem(workshop, '999')
    fs.rmSync(path.join(workshop, '999'), { recursive: true })
    await sleep(SETTLE)
    expect(importById).not.toHaveBeenCalled()
  })

  it('keeps importing after one import failed', async () => {
    importById.mockImplementation(async (id) => {
      if (id === '111') throw new Error('Steam did not answer')
      return { id }
    })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await start()
    addItem(workshop, '111')
    addItem(workshop, '222')
    await sleep(SETTLE)
    expect(importById.mock.calls.map((c) => c[0]).sort()).toEqual(['111', '222'])
    expect(sent).toHaveLength(1)
  })

  it('watches extra library folders and imports by full path', async () => {
    const extra = path.join(root, 'disk2')
    fs.mkdirSync(extra)
    addItem(extra, '5000')
    extraRoots = [extra]
    await start()
    await setTreeWritable(extra, false)
    await setTreeWritable(extra, true)
    addItem(extra, '5001')
    await sleep(SETTLE)
    expect(importLocal.mock.calls.map((c) => c[0])).toEqual([path.join(extra, '5001')])
    expect(importById).not.toHaveBeenCalled()
  })

  it('leaves an extra library folder that is not mounted alone', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    extraRoots = [path.join(root, 'unmounted')]
    await start()
    expect(fs.existsSync(extraRoots[0])).toBe(false)
  })
})
