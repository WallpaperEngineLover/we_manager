import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { WallpaperMeta } from '@shared/types'
import { fakeMounts } from '../test-utils/fakeMounts'

let roots: string[] = []
let onScreen: string[] = []
let busy: string[] = []
const wallpapers = new Map<string, WallpaperMeta>()
const saveLibrary = vi.fn<(changes: object) => void>()
const unsubscribe = vi.fn<(id: bigint) => Promise<void>>(async () => {})

vi.mock('electron', () => ({ app: { getPath: () => os.tmpdir() } }))
vi.mock('./config.service', () => ({ getConfiguredBackupPath: () => null }))
vi.mock('../i18n', () => ({ t: (key: string) => key }))
vi.mock('../utils/paths', () => ({ getExtraLibraryRoots: () => roots }))
vi.mock('./display.service', () => ({
  getWallpapersInUse: () => new Set([...onScreen, ...busy])
}))
vi.mock('./steam.service', () => ({ unsubscribeFromItem: (id: bigint) => unsubscribe(id) }))
vi.mock('./library.service', () => ({
  getWallpaper: (id: string) => wallpapers.get(id) ?? null,
  getAllWallpapers: () => [...wallpapers.values()],
  updateWallpaper: (id: string, patch: Partial<WallpaperMeta>) =>
    wallpapers.set(id, { ...wallpapers.get(id)!, ...patch }),
  dropWallpaper: (id: string) => wallpapers.delete(id),
  applyWallpaperChanges: (changes: object) => { saveLibrary(changes) },
  normalizeType: (t?: string) => t ?? 'scene',
  normalizeRating: () => 'everyone'
}))

const { state: videoState } = await import('./video-job-state')
const { deleteLocalWallpapers, transferWallpapers } = await import('./library-transfer.service')
const { setLockedRoot } = await import('../utils/workshopLockState')

const send = vi.fn<() => void>()
const win = { isDestroyed: () => false, webContents: { send } } as never

let tmp = ''
let target = ''

function addWallpaper(id: string, dir: string, source: WallpaperMeta['source']): void {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ preview: 'preview.jpg' }))
  fs.writeFileSync(path.join(dir, 'preview.jpg'), 'jpg')
  wallpapers.set(id, {
    id,
    title: id,
    type: 'scene',
    localPath: dir,
    previewLocal: path.join(dir, 'preview.jpg'),
    createdAt: 0,
    updatedAt: 0,
    subscribed: source === 'workshop',
    appliedCount: 0,
    source,
    tags: [],
    categories: []
  })
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wem-transfer-'))
  target = path.join(tmp, 'hdd')
  fs.mkdirSync(target)
  roots = [path.join(tmp, 'ssd'), target]
  onScreen = []
  busy = []
  wallpapers.clear()
  unsubscribe.mockClear()
  saveLibrary.mockClear()
  send.mockReset()
})

afterEach(() => {
  vi.restoreAllMocks()
  setLockedRoot(null)
  fs.rmSync(tmp, { recursive: true, force: true })
})

describe('transferWallpapers', () => {
  it('copies without touching the entry or the original', async () => {
    const src = path.join(tmp, 'ssd', '111')
    addWallpaper('111', src, 'local')
    const result = await transferWallpapers(['111'], target, 'copy', win)
    expect(result).toEqual({ done: 1, alreadyThere: 0, failed: [] })
    expect(fs.existsSync(path.join(target, '111', 'project.json'))).toBe(true)
    expect(fs.existsSync(src)).toBe(true)
    expect(wallpapers.get('111')!.localPath).toBe(src)
  })

  it('moves a local wallpaper and points the entry at the new folder', async () => {
    const src = path.join(tmp, 'ssd', 'mine')
    addWallpaper('mine', src, 'local')
    await transferWallpapers(['mine'], target, 'move', win)
    const dest = path.join(target, 'mine')
    expect(fs.existsSync(src)).toBe(false)
    expect(wallpapers.get('mine')).toMatchObject({ localPath: dest, previewLocal: path.join(dest, 'preview.jpg') })
    expect(unsubscribe).not.toHaveBeenCalled()
  })

  it('unsubscribes a moved workshop wallpaper and makes it local', async () => {
    addWallpaper('222', path.join(tmp, 'workshop', '222'), 'workshop')
    await transferWallpapers(['222'], target, 'move', win)
    expect(unsubscribe).toHaveBeenCalledWith(222n)
    expect(wallpapers.get('222')).toMatchObject({ source: 'local', subscribed: false })
  })

  it('keeps the original when unsubscribing fails', async () => {
    const src = path.join(tmp, 'workshop', '333')
    addWallpaper('333', src, 'workshop')
    unsubscribe.mockRejectedValueOnce(new Error('Steam is not running'))
    const result = await transferWallpapers(['333'], target, 'move', win)
    expect(result.failed[0].reason).toMatch(/unsubscribing failed/)
    expect(fs.existsSync(src)).toBe(true)
    expect(wallpapers.get('333')!.source).toBe('workshop')
  })

  it('does not move out of a locked workshop folder, but still copies from it', async () => {
    const src = path.join(tmp, 'workshop', '666')
    addWallpaper('666', src, 'workshop')
    setLockedRoot(path.join(tmp, 'workshop'))

    const moved = await transferWallpapers(['666'], target, 'move', win)
    expect(moved.failed.map((f) => f.reason)).toEqual(['workshopLock.blocked'])
    expect(fs.existsSync(path.join(target, '666'))).toBe(false)
    expect(unsubscribe).not.toHaveBeenCalled()

    expect(await transferWallpapers(['666'], target, 'copy', win)).toMatchObject({ done: 1, failed: [] })
  })

  it('changes nothing when the folder gets locked while the copy runs', async () => {
    const src = path.join(tmp, 'workshop', '777')
    addWallpaper('777', src, 'workshop')
    send.mockImplementation(() => { setLockedRoot(path.join(tmp, 'workshop')) })

    const result = await transferWallpapers(['777'], target, 'move', win)
    expect(result.failed.map((f) => f.reason)).toEqual(['workshopLock.blocked'])
    expect(unsubscribe).not.toHaveBeenCalled()
    expect(wallpapers.get('777')).toMatchObject({ source: 'workshop', localPath: src })
    expect(fs.existsSync(src)).toBe(true)
  })

  it('keeps the original when the wallpaper goes on a screen while the copy runs', async () => {
    const src = path.join(tmp, 'ssd', '778')
    addWallpaper('778', src, 'local')
    send.mockImplementation(() => { onScreen = ['778'] })

    const result = await transferWallpapers(['778'], target, 'move', win)
    expect(result.failed.map((f) => f.id)).toEqual(['778'])
    expect(wallpapers.get('778')).toMatchObject({ localPath: src })
    expect(fs.existsSync(path.join(src, 'project.json'))).toBe(true)
  })

  it('refuses to overwrite a different folder and to move what is on a screen', async () => {
    addWallpaper('444', path.join(tmp, 'ssd', '444'), 'local')
    fs.mkdirSync(path.join(target, '444'))
    fs.writeFileSync(path.join(target, '444', 'other.txt'), 'x')
    addWallpaper('555', path.join(tmp, 'ssd', '555'), 'local')
    onScreen = ['555']

    const result = await transferWallpapers(['444', '555'], target, 'move', win)
    expect(result.failed.map((f) => f.id)).toEqual(['444', '555'])
    expect(fs.existsSync(path.join(tmp, 'ssd', '555'))).toBe(true)
    expect(fs.existsSync(path.join(target, '444', 'other.txt'))).toBe(true)
  })

  it('refuses to move what a playlist or schedule is switching to, but still copies it', async () => {
    const src = path.join(tmp, 'ssd', '888')
    addWallpaper('888', src, 'local')
    busy = ['888']

    const moved = await transferWallpapers(['888'], target, 'move', win)
    expect(moved.failed.map((f) => f.id)).toEqual(['888'])
    expect(moved.failed[0].reason).toMatch(/playlist or schedule/)
    expect(fs.existsSync(src)).toBe(true)
    expect(wallpapers.get('888')!.localPath).toBe(src)

    expect(await transferWallpapers(['888'], target, 'copy', win)).toMatchObject({ done: 1, failed: [] })
  })

  it('finishes an interrupted copy in the target before looking at what is there', async () => {
    const src = path.join(tmp, 'ssd', '999')
    addWallpaper('999', src, 'local')
    fs.cpSync(src, path.join(target, '.999.old'), { recursive: true })
    expect(await transferWallpapers(['999'], target, 'move', win)).toMatchObject({ done: 1, failed: [] })
    expect(fs.readdirSync(target)).toEqual(['999'])
    expect(fs.existsSync(src)).toBe(false)
  })

  it('reuses an identical folder left by an earlier copy after checking it on disk', async () => {
    const src = path.join(tmp, 'ssd', '777')
    addWallpaper('777', src, 'local')
    fs.cpSync(src, path.join(target, '777'), { recursive: true })
    expect(await transferWallpapers(['777'], target, 'move', win)).toMatchObject({ done: 1, failed: [] })
    expect(fs.existsSync(src)).toBe(false)
    expect(wallpapers.get('777')!.localPath).toBe(path.join(target, '777'))
  })

  it('never takes another path to the same folder for a second copy', async () => {
    const real = path.join(tmp, 'steam')
    addWallpaper('111', path.join(real, '111'), 'workshop')
    const alias = path.join(tmp, 'alias')
    fs.symlinkSync(real, alias)
    roots = [alias]
    expect(await transferWallpapers(['111'], alias, 'move', win)).toEqual({ done: 0, alreadyThere: 1, failed: [] })
    expect(unsubscribe).not.toHaveBeenCalled()
    expect(fs.existsSync(path.join(real, '111', 'project.json'))).toBe(true)
  })

  it('takes the base of a preset along and does not take one away from its presets', async () => {
    const ssd = path.join(tmp, 'ssd')
    addWallpaper('100', path.join(ssd, '100'), 'local')
    fs.writeFileSync(path.join(ssd, '100', 'project.json'), '{"file":"preview.jpg"}')
    addWallpaper('200', path.join(ssd, '200'), 'local')
    fs.writeFileSync(path.join(ssd, '200', 'project.json'), '{"dependency":"100"}')

    expect((await transferWallpapers(['100'], target, 'move', win)).failed.map((f) => f.reason)).toEqual(['transfer.neededByPreset'])
    expect(await transferWallpapers(['200'], target, 'move', win)).toMatchObject({ done: 1, failed: [] })
    expect(fs.existsSync(path.join(target, '100', 'preview.jpg'))).toBe(true)
    expect(fs.existsSync(path.join(ssd, '100'))).toBe(true)
    expect(await transferWallpapers(['100'], target, 'move', win)).toMatchObject({ done: 1, failed: [] })
  })

  it('leaves a wallpaper with a link or an optimized video waiting for an answer where it is', async () => {
    const src = path.join(tmp, 'ssd', 'linked')
    addWallpaper('linked', src, 'local')
    fs.symlinkSync('preview.jpg', path.join(src, 'now.jpg'))
    addWallpaper('staged', path.join(tmp, 'ssd', 'staged'), 'local')
    videoState.staged = { id: 'staged' } as never
    try {
      const { failed } = await transferWallpapers(['linked', 'staged'], target, 'move', win)
      expect(failed.map((f) => f.reason)).toEqual(['transfer.hasLink', 'transfer.videoPending'])
    } finally {
      videoState.staged = null
    }
    expect(fs.readdirSync(target)).toEqual([])
    expect(fs.existsSync(src)).toBe(true)
  })

  it('does not copy into the empty mount point of a library', async () => {
    fakeMounts([target])
    addWallpaper('111', path.join(tmp, 'ssd', '111'), 'local')
    await expect(transferWallpapers(['111'], target, 'move', win)).rejects.toThrow(/drive mounted/)
    expect(fs.readdirSync(target)).toEqual([])
  })

  it('copies into a library whose wallpapers were deleted by hand', async () => {
    fakeMounts([])
    addWallpaper('there', path.join(target, 'there'), 'local')
    fs.rmSync(path.join(target, 'there'), { recursive: true })
    addWallpaper('111', path.join(tmp, 'ssd', '111'), 'local')
    expect(await transferWallpapers(['111'], target, 'copy', win)).toMatchObject({ done: 1, failed: [] })
  })

  it.each([['base', 'preset'], ['preset', 'base']])('moves a preset and its base in one go, selected as %s and %s', async (...ids) => {
    const from = path.join(tmp, 'ssd')
    addWallpaper('100', path.join(from, '100'), 'local')
    addWallpaper('200', path.join(from, '200'), 'local')
    fs.writeFileSync(path.join(from, '100', 'project.json'), '{"file":"a.mp4"}')
    fs.writeFileSync(path.join(from, '200', 'project.json'), '{"dependency":"100"}')
    wallpapers.get('100')!.file = 'a.mp4'
    const result = await transferWallpapers(ids.map((id) => (id === 'base' ? '100' : '200')), target, 'move', win)
    expect(result.failed).toEqual([])
    expect(fs.readdirSync(from)).toEqual([])
    expect(fs.readdirSync(target).sort()).toEqual(['100', '200'])
  })

  it('counts wallpapers already in that library and rejects unknown folders', async () => {
    addWallpaper('666', path.join(target, '666'), 'local')
    expect(await transferWallpapers(['666'], target, 'copy', win)).toMatchObject({ done: 0, alreadyThere: 1 })
    await expect(transferWallpapers(['666'], path.join(tmp, 'elsewhere'), 'copy', win)).rejects.toThrow(
      /not a library folder/
    )
  })
})

describe('deleteLocalWallpapers', () => {
  it('deletes the folder and the entry of a local wallpaper', async () => {
    const dir = path.join(target, 'my-video')
    addWallpaper('my-video', dir, 'local')
    expect(await deleteLocalWallpapers(['my-video'])).toEqual({ removed: 1, failed: [] })
    expect(fs.existsSync(dir)).toBe(false)
    expect(wallpapers.has('my-video')).toBe(false)
  })

  it('drops each entry at once and writes the library once, also when one of them fails', async () => {
    for (const id of ['a', 'shown', 'b']) addWallpaper(id, path.join(target, id), 'local')
    onScreen = ['shown']
    expect(await deleteLocalWallpapers(['a', 'shown', 'b'])).toMatchObject({ removed: 2, failed: [{ id: 'shown' }] })
    expect([...wallpapers.keys()]).toEqual(['shown'])
    expect(saveLibrary).toHaveBeenCalledOnce()
  })

  it('leaves workshop items, backups, folders outside a library and wallpapers on a screen alone', async () => {
    addWallpaper('111', path.join(tmp, 'workshop', '111'), 'workshop')
    addWallpaper('222', path.join(tmp, 'backup', '222'), 'backup')
    addWallpaper('elsewhere', path.join(tmp, 'other', 'elsewhere'), 'local')
    addWallpaper('shown', path.join(target, 'shown'), 'local')
    onScreen = ['shown']
    const result = await deleteLocalWallpapers(['111', '222', 'elsewhere', 'shown'])
    expect(result.removed).toBe(0)
    expect(saveLibrary).not.toHaveBeenCalled()
    expect(result.failed.map((f) => f.id)).toEqual(['111', '222', 'elsewhere', 'shown'])
    for (const id of ['111', '222', 'elsewhere', 'shown']) {
      expect(wallpapers.has(id)).toBe(true)
      expect(fs.existsSync(wallpapers.get(id)!.localPath!)).toBe(true)
    }
  })

  it('leaves a backed up wallpaper in the library as its backup', async () => {
    const dir = path.join(target, 'mine')
    const backupDir = path.join(tmp, 'backup', 'mine')
    addWallpaper('mine', backupDir, 'backup')
    addWallpaper('mine', dir, 'local')
    wallpapers.set('mine', { ...wallpapers.get('mine')!, backedUp: true, backupDir })
    expect(await deleteLocalWallpapers(['mine'])).toEqual({ removed: 1, failed: [] })
    expect(fs.existsSync(dir)).toBe(false)
    expect(wallpapers.get('mine')).toMatchObject({
      source: 'backup',
      localPath: backupDir,
      previewLocal: path.join(backupDir, 'preview.jpg')
    })
  })

  it('drops the entry when the folder is already gone', async () => {
    const dir = path.join(target, 'gone')
    addWallpaper('gone', dir, 'local')
    fs.rmSync(dir, { recursive: true })
    expect(await deleteLocalWallpapers(['gone'])).toEqual({ removed: 1, failed: [] })
    expect(wallpapers.has('gone')).toBe(false)
  })
})
