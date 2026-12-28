import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { WallpaperMeta } from '@shared/types'
import { fakeMounts } from '../test-utils/fakeMounts'

let backupRoot = ''
const wallpapers = new Map<string, WallpaperMeta>()

vi.mock('electron', () => ({ app: { getPath: () => os.tmpdir() } }))
vi.mock('./config.service', () => ({ getConfiguredBackupPath: () => backupRoot }))
vi.mock('../i18n', () => ({ t: (key: string) => key }))
vi.mock('./library.service', () => ({
  getWallpaper: (id: string) => wallpapers.get(id) ?? null,
  getAllWallpapers: () => [...wallpapers.values()],
  updateWallpaper: (id: string, patch: Partial<WallpaperMeta>) =>
    wallpapers.set(id, { ...wallpapers.get(id)!, ...patch }),
  upsertWallpaper: (meta: WallpaperMeta) => wallpapers.set(meta.id, meta),
  deleteWallpaper: (id: string) => wallpapers.delete(id),
  applyWallpaperChanges: (c: {
    upserts?: WallpaperMeta[]
    patches?: { id: string; patch: Partial<WallpaperMeta> }[]
    deletes?: string[]
  }) => {
    for (const m of c.upserts ?? []) wallpapers.set(m.id, m)
    for (const { id, patch } of c.patches ?? []) wallpapers.set(id, { ...wallpapers.get(id)!, ...patch })
    for (const id of c.deletes ?? []) wallpapers.delete(id)
  },
  getDirSizeAsync: async function size(dir: string): Promise<number> {
    let total = 0
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      total += e.isDirectory() ? await size(path.join(dir, e.name)) : fs.statSync(path.join(dir, e.name)).size
    }
    return total
  },
  sizeRepairs: async (list: WallpaperMeta[]) => {
    const dirSize = (dir: string): number =>
      fs.readdirSync(dir, { withFileTypes: true }).reduce(
        (total, e) => total + (e.isDirectory() ? dirSize(path.join(dir, e.name)) : fs.statSync(path.join(dir, e.name)).size),
        0
      )
    const patches: { id: string; patch: Partial<WallpaperMeta> }[] = []
    for (const w of list) {
      if (w.source === 'workshop' || w.downloading || !w.localPath || !fs.existsSync(w.localPath)) continue
      const fileSize = dirSize(w.localPath)
      if (fileSize > 0 && fileSize !== w.fileSize) patches.push({ id: w.id, patch: { fileSize } })
    }
    return patches
  },
  normalizeType: (t?: string) => t ?? 'scene',
  normalizeRating: (r?: string) => r?.toLowerCase() ?? 'everyone',
  deriveRatingFromTags: (tags: string[]) => tags.find((tag) => tag === 'Mature')?.toLowerCase(),
  stricterRating: (a: string, b?: string) => (b === 'mature' ? b : a)
}))

const backup = await import('./backup.service')

const win = { isDestroyed: () => false, webContents: { send: vi.fn<() => void>() } } as never

let tmp = ''
let source = ''

function writeFiles(dir: string, files: Record<string, string>): void {
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    fs.writeFileSync(path.join(dir, rel), content)
  }
}

const dest = (): string => path.join(backupRoot, '123')
const partial = (): string => path.join(backupRoot, '.123.partial')
const old = (): string => path.join(backupRoot, '.123.old')
const mark = (): string => path.join(backupRoot, '.123.verified')
const read = (dir: string): string => fs.readFileSync(path.join(dir, 'project.json'), 'utf8')

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wem-backup-'))
  backupRoot = path.join(tmp, 'backups')
  fs.mkdirSync(backupRoot)
  source = path.join(tmp, 'workshop', '123')
  writeFiles(source, { 'project.json': '{}', 'materials/a.tex': 'aaaa', 'scene.pkg': 'pkg' })
  wallpapers.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
  fs.rmSync(tmp, { recursive: true, force: true })
})

describe('backupWallpaper', () => {
  it('copies, verifies and leaves no staging folder behind', async () => {
    const dir = await backup.backupWallpaper('123', source, win)
    expect(dir).toBe(path.join(backupRoot, '123'))
    expect(await backup.backupMatchesSource(source, dir)).toBe(true)
    expect(fs.readdirSync(backupRoot)).toEqual(['123'])
  })

  it('refuses while the drive of the backup folder is not mounted', async () => {
    fs.rmdirSync(backupRoot)
    await expect(backup.backupWallpaper('123', source, win)).rejects.toThrow('backup.driveMissing')
    expect(fs.existsSync(backupRoot)).toBe(false)

    fs.mkdirSync(backupRoot)
    fakeMounts([tmp])
    await expect(backup.backupWallpaper('123', source, win)).rejects.toThrow('backup.driveMissing')
    expect(fs.readdirSync(backupRoot)).toEqual([])
  })

  it('goes into a backup folder whose backups were deleted by hand', async () => {
    fakeMounts(['/mnt/other'])
    wallpapers.set('9', { ...base, id: '9', source: 'backup', localPath: path.join(backupRoot, '9'), backedUp: true })
    await backup.backupWallpaper('123', source, win)
    expect(fs.readdirSync(backupRoot)).toEqual(['123'])
    expect(wallpapers.has('9')).toBe(true)
  })

  it('refuses a backup folder that is another path to the workshop folder', async () => {
    fs.rmdirSync(backupRoot)
    fs.symlinkSync(path.dirname(source), backupRoot)
    await expect(backup.backupWallpaper('123', source, win)).rejects.toThrow(/already lives/)
    expect(read(source)).toBe('{}')
  })

  it('takes the base of a preset along', async () => {
    writeFiles(path.join(tmp, 'workshop', '100'), { 'project.json': '{"file":"a.mp4"}', 'a.mp4': 'v' })
    fs.writeFileSync(path.join(source, 'project.json'), '{"dependency":"100"}')
    wallpapers.set('123', { ...base, id: '123', source: 'workshop', localPath: source })
    expect(await backup.presetsUsing(path.join(tmp, 'workshop', '100'))).toEqual(['t'])
    await backup.backupWallpaper('123', source, win)
    expect(fs.existsSync(path.join(backupRoot, '100', 'a.mp4'))).toBe(true)
  })

  it('refuses a link it would leave out, and never calls such a copy complete', async () => {
    fs.mkdirSync(dest())
    writeFiles(dest(), { 'project.json': '{}', 'materials/a.tex': 'aaaa', 'scene.pkg': 'pkg' })
    expect(await backup.backupMatchesSource(source, dest())).toBe(true)
    fs.symlinkSync('scene.pkg', path.join(source, 'current.pkg'))
    expect(await backup.backupMatchesSource(source, dest())).toBe(false)
    await expect(backup.backupWallpaper('123', source, win)).rejects.toThrow('transfer.hasLink')
  })

  it('refuses a folder without project.json', async () => {
    fs.rmSync(path.join(source, 'project.json'))
    await expect(backup.backupWallpaper('123', source, win)).rejects.toThrow(/project.json/)
    expect(fs.existsSync(path.join(backupRoot, '123'))).toBe(false)
  })

  it('ignores the shader cache Wallpaper Engine writes into the wallpaper', async () => {
    writeFiles(source, { 'shaders/blobsSM40/abc.dxs': 'blob', 'shaders/custom.frag': 'void main() {}' })
    const dir = await backup.backupWallpaper('123', source, win)
    expect(fs.existsSync(path.join(dir, 'shaders/blobsSM40'))).toBe(false)
    expect(fs.existsSync(path.join(dir, 'shaders/custom.frag'))).toBe(true)
    writeFiles(source, { 'shaders/blobsSM40/def.dxs': 'another blob' })
    expect(await backup.backupMatchesSource(source, dir)).toBe(true)
  })

  it('leaves the unfinished result of a video optimization out', async () => {
    writeFiles(source, { '.a.optimizing.mp4': 'half', 'my.optimizing.mp4': 'v' })
    const dir = await backup.backupWallpaper('123', source, win)
    expect(fs.readdirSync(dir)).toContain('my.optimizing.mp4')
    expect(fs.readdirSync(dir)).not.toContain('.a.optimizing.mp4')
    expect(await backup.backupMatchesSource(source, dir)).toBe(true)
  })

  it('does not carry the read-only mode of a locked workshop folder over to the copy', async () => {
    fs.chmodSync(path.join(source, 'scene.pkg'), 0o444)
    fs.chmodSync(path.join(source, 'materials/a.tex'), 0o444)
    const dir = await backup.backupWallpaper('123', source, win)
    expect(fs.statSync(path.join(dir, 'scene.pkg')).mode & 0o777).toBe(0o644)
    expect(fs.statSync(path.join(dir, 'materials/a.tex')).mode & 0o200).toBe(0o200)
    expect(await backup.backupMatchesSource(source, dir)).toBe(true)
  })

  it('replaces a corrupted backup', async () => {
    const dir = await backup.backupWallpaper('123', source, win)
    fs.writeFileSync(path.join(dir, 'materials/a.tex'), 'aaab')
    expect(await backup.backupMatchesSource(source, dir)).toBe(false)
    fs.writeFileSync(path.join(dir, 'stray'), 'x')
    await backup.backupWallpaper('123', source, win)
    expect(await backup.backupMatchesSource(source, dir)).toBe(true)
    expect(fs.readdirSync(backupRoot)).toEqual(['123'])
  })
})

describe('interrupted copies', () => {
  beforeEach(() => fs.mkdirSync(backupRoot, { recursive: true }))

  it('finishes the swap when it died between the two renames after verifying', async () => {
    writeFiles(old(), { 'project.json': 'previous' })
    writeFiles(partial(), { 'project.json': 'new' })
    fs.writeFileSync(mark(), '')
    await backup.recoverInterruptedCopy(dest())
    expect(read(dest())).toBe('new')
    expect(fs.readdirSync(backupRoot)).toEqual(['123'])
  })

  it('puts the previous backup back when the new copy was never verified', async () => {
    writeFiles(old(), { 'project.json': 'previous' })
    writeFiles(partial(), { 'project.json': 'half' })
    await backup.recoverInterruptedCopy(dest())
    expect(read(dest())).toBe('previous')
    expect(fs.readdirSync(backupRoot)).toEqual(['123'])
  })

  it('puts the previous backup back when nothing else is left', async () => {
    writeFiles(old(), { 'project.json': 'previous' })
    await backup.recoverInterruptedCopy(dest())
    expect(read(dest())).toBe('previous')
    expect(fs.readdirSync(backupRoot)).toEqual(['123'])
  })

  it('drops the leftovers of a finished swap and of a copy that died midway', async () => {
    writeFiles(dest(), { 'project.json': 'current' })
    writeFiles(old(), { 'project.json': 'previous' })
    writeFiles(partial(), { 'project.json': 'half' })
    fs.writeFileSync(mark(), '')
    await backup.recoverInterruptedCopy(dest())
    expect(read(dest())).toBe('current')
    expect(fs.readdirSync(backupRoot)).toEqual(['123'])
  })

  it('does not promote an unverified first copy', async () => {
    writeFiles(partial(), { 'project.json': 'half' })
    await backup.recoverInterruptedCopy(dest())
    expect(fs.readdirSync(backupRoot)).toEqual([])
  })

  it('leaves other folders alone', async () => {
    writeFiles(path.join(backupRoot, '.mine.old'), { 'project.json': 'x' })
    writeFiles(path.join(backupRoot, '.other'), { 'project.json': 'y' })
    writeFiles(dest(), { 'project.json': 'current' })
    await backup.recoverInterruptedCopies(backupRoot)
    expect(read(dest())).toBe('current')
    expect(fs.existsSync(path.join(backupRoot, '.other'))).toBe(true)
    expect(fs.existsSync(path.join(backupRoot, 'mine'))).toBe(true)
  })

  it('leaves hidden files of the user alone', async () => {
    writeFiles(path.join(backupRoot, '.config.old'), { 'kwinrc': 'x' })
    writeFiles(path.join(backupRoot, 'config'), { 'kwinrc': 'y' })
    fs.writeFileSync(path.join(backupRoot, '.bashrc.old'), 'alias')
    writeFiles(path.join(backupRoot, '.film.partial'), { 'film.mkv': 'x' })
    const before = fs.readdirSync(backupRoot).sort()
    await backup.recoverInterruptedCopies(backupRoot)
    expect(fs.readdirSync(backupRoot).sort()).toEqual(before)
  })

  it('clears a copy that has no project.json yet when its name is one of ours', async () => {
    wallpapers.set('own', { ...base, id: 'own', source: 'local', localPath: path.join(tmp, 'library', 'My film') })
    for (const name of ['123', 'My film', 'film']) writeFiles(path.join(backupRoot, `.${name}.partial`), { 'a.pkg': 'x' })
    await backup.recoverInterruptedCopies(backupRoot)
    expect(fs.readdirSync(backupRoot)).toEqual(['.film.partial'])
  })

  it('relinks a backup the scan would have lost to the hidden folder', async () => {
    writeFiles(old(), { 'project.json': '{}', 'a.pkg': 'p' })
    writeFiles(partial(), { 'project.json': '{}' })
    wallpapers.set('123', { ...base, id: '123', source: 'workshop', localPath: source, backedUp: true, backupDir: dest() })
    const result = await backup.scanBackupFolder()
    expect(result.unlinked).toBe(0)
    expect(wallpapers.get('123')?.backedUp).toBe(true)
    expect(fs.existsSync(path.join(dest(), 'a.pkg'))).toBe(true)
  })

  it('does not touch the staging folder of a copy that is running', async () => {
    const spy = vi.spyOn(fs.promises, 'rename')
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const copyFile = fs.promises.copyFile
    vi.spyOn(fs.promises, 'copyFile').mockImplementation(async (...args) => {
      await gate
      return copyFile(...args)
    })
    const running = backup.backupWallpaper('123', source, win)
    await vi.waitFor(() => { expect(fs.existsSync(partial())).toBe(true) })
    await backup.scanBackupFolder()
    expect(fs.existsSync(partial())).toBe(true)
    await expect(backup.backupWallpaper('123', source, win)).rejects.toThrow(/already being written/)
    release()
    await running
    expect(read(dest())).toBe('{}')
    expect(fs.readdirSync(backupRoot)).toEqual(['123'])
    spy.mockRestore()
    vi.restoreAllMocks()
  })

  it('puts the previous backup back when the final rename fails', async () => {
    const first = await backup.backupWallpaper('123', source, win)
    fs.writeFileSync(path.join(first, 'marker.txt'), 'previous backup')
    const rename = fs.promises.rename
    vi.spyOn(fs.promises, 'rename').mockImplementation(async (from, to) => {
      if (String(to) === dest() && String(from) === partial()) throw new Error('disk gone')
      return rename(from, to)
    })
    await expect(backup.backupWallpaper('123', source, win)).rejects.toThrow('disk gone')
    vi.restoreAllMocks()
    expect(fs.readFileSync(path.join(dest(), 'marker.txt'), 'utf8')).toBe('previous backup')
    expect(fs.readdirSync(backupRoot)).toEqual(['123'])
  })

  it('recovers a crashed state before the next copy starts', async () => {
    writeFiles(old(), { 'project.json': 'previous', 'marker.txt': 'previous backup' })
    writeFiles(partial(), { 'project.json': 'half' })
    await backup.backupWallpaper('123', source, win)
    expect(fs.readdirSync(backupRoot)).toEqual(['123'])
    expect(await backup.backupMatchesSource(source, dest())).toBe(true)
  })
})

describe('backupMatchesSource', () => {
  it('detects missing files and size changes', async () => {
    const dir = await backup.backupWallpaper('123', source, win)
    fs.rmSync(path.join(dir, 'scene.pkg'))
    expect(await backup.backupMatchesSource(source, dir)).toBe(false)
    expect(await backup.backupMatchesSource(source, path.join(tmp, 'nope'))).toBe(false)
  })
})

const base = { title: 't', type: 'scene', contentRating: 'everyone', createdAt: 0, updatedAt: 0, subscribed: false, appliedCount: 0, tags: [], categories: [] } as unknown as WallpaperMeta

describe('removeBackup', () => {

  it('drops a backup entry whose folder no longer exists', async () => {
    fs.mkdirSync(path.join(tmp, 'gone'))
    wallpapers.set('9', { ...base, id: '9', source: 'backup', localPath: path.join(tmp, 'gone', '9'), backedUp: true })
    await backup.removeBackup('9')
    expect(wallpapers.has('9')).toBe(false)
  })

  it('keeps the entry while the drive of the backup is unplugged', async () => {
    wallpapers.set('9', { ...base, id: '9', source: 'backup', localPath: path.join(tmp, 'usb', '9'), backedUp: true })
    await expect(backup.removeBackup('9')).rejects.toThrow('backup.driveMissing')
    expect(wallpapers.has('9')).toBe(true)
  })

  it('keeps the entry while an empty folder stands in for the drive, unless only the entry is to go', async () => {
    fakeMounts([tmp])
    wallpapers.set('123', { ...base, id: '123', source: 'workshop', localPath: source, backedUp: true, backupDir: dest() })
    wallpapers.set('9', { ...base, id: '9', source: 'backup', localPath: path.join(backupRoot, '9') })
    await expect(backup.removeBackup('123')).rejects.toBeInstanceOf(backup.BackupDriveMissingError)
    expect(wallpapers.get('123')?.backedUp).toBe(true)

    writeFiles(path.join(backupRoot, '9'), { 'project.json': '{}' })
    expect(await backup.removeBackup('123', true)).toEqual({ keptDir: null })
    expect(await backup.removeBackup('9', true)).toEqual({ keptDir: null })
    expect(wallpapers.get('123')).toMatchObject({ source: 'workshop', backedUp: false })
    expect(wallpapers.has('9')).toBe(false)
    expect(fs.existsSync(path.join(backupRoot, '9', 'project.json'))).toBe(true)
  })

  it('keeps the only copy when the backup is the wallpaper itself under another path', async () => {
    fs.symlinkSync(path.dirname(source), path.join(tmp, 'alias'))
    wallpapers.set('123', { ...base, id: '123', source: 'workshop', localPath: source, backedUp: true, backupDir: path.join(tmp, 'alias', '123') })
    await backup.removeBackup('123')
    expect(fs.existsSync(source)).toBe(true)
  })

  it('deletes the backup of a workshop entry and keeps the workshop copy', async () => {
    const dir = await backup.backupWallpaper('123', source, win)
    wallpapers.set('123', { ...base, id: '123', source: 'workshop', localPath: source, backedUp: true, backupDir: dir })
    await backup.removeBackup('123')
    expect(fs.existsSync(dir)).toBe(false)
    expect(fs.existsSync(source)).toBe(true)
    expect(wallpapers.get('123')?.backedUp).toBe(false)
  })

  it('keeps the folder and the entry while the workshop folder is locked', async () => {
    const { setLockedRoot } = await import('../utils/workshopLockState')
    const dir = path.join(backupRoot, '55')
    writeFiles(dir, { 'project.json': '{}' })
    wallpapers.set('55', { ...base, id: '55', source: 'workshop', localPath: source, backedUp: true, backupDir: dir })
    setLockedRoot(backupRoot)
    try {
      await expect(backup.removeBackup('55')).rejects.toThrow(/locked/)
    } finally {
      setLockedRoot(null)
    }
    expect(fs.existsSync(dir)).toBe(true)
    expect(wallpapers.get('55')?.backedUp).toBe(true)
  })

  it('never deletes a folder outside the backup folder', async () => {
    const outside = path.join(tmp, 'elsewhere')
    writeFiles(outside, { 'project.json': '{}' })
    wallpapers.set('7', { ...base, id: '7', source: 'backup', localPath: outside, backedUp: true })
    const { keptDir } = await backup.removeBackup('7')
    expect(keptDir).toBe(outside)
    expect(fs.existsSync(outside)).toBe(true)
    expect(wallpapers.has('7')).toBe(false)
  })
})

describe('scanBackupFolder', () => {
  it('drops missing and corrupted backup entries and skips corrupted folders', async () => {
    writeFiles(path.join(backupRoot, 'good'), { 'project.json': '{"type":"video","file":"a.mp4"}', 'a.mp4': 'v' })
    writeFiles(path.join(backupRoot, 'nofile'), { 'project.json': '{"type":"video","file":"a.mp4"}' })
    writeFiles(path.join(backupRoot, 'badjson'), { 'project.json': '{nope' })
    writeFiles(path.join(backupRoot, 'scene'), { 'project.json': '{"type":"scene","file":"scene.json"}', 'scene.pkg': 'p' })
    writeFiles(path.join(backupRoot, 'preset'), { 'project.json': '{"dependency":"1"}' })
    wallpapers.set('gone', { ...base, id: 'gone', source: 'backup', localPath: path.join(backupRoot, 'gone'), backedUp: true })
    wallpapers.set('nofile', { ...base, id: 'nofile', source: 'backup', localPath: path.join(backupRoot, 'nofile'), backedUp: true })
    wallpapers.set('offline', { ...base, id: 'offline', source: 'backup', localPath: path.join(tmp, 'unmounted', 'offline'), backedUp: true })

    const result = (await backup.scanBackupFolder())
    expect(result.removed).toBe(2)
    expect(result.corrupted.sort()).toEqual(['badjson', 'nofile'])
    expect([...wallpapers.keys()].sort()).toEqual(['good', 'offline', 'preset', 'scene'])
    expect(wallpapers.get('good')?.fileSize).toBe(fs.statSync(path.join(backupRoot, 'good', 'project.json')).size + 1)

    const again = await backup.scanBackupFolder()
    expect(again.imported).toBe(0)
    expect(again.skipped).toBe(3)
  })

  it('finds the main file whatever its case', async () => {
    writeFiles(path.join(backupRoot, 'cased'), { 'project.json': '{"type":"video","file":"Videos/Clip.MP4"}', 'videos/clip.mp4': 'v' })
    expect((await backup.scanBackupFolder()).corrupted).toEqual([])
    expect(wallpapers.has('cased')).toBe(true)
  })

  it('keeps entries while the drive is missing or a project.json is damaged', async () => {
    wallpapers.set('off', { ...base, id: 'off', source: 'backup', localPath: path.join(backupRoot, 'off'), backedUp: true })
    expect((await backup.scanBackupFolder()).removed).toBe(0)
    writeFiles(path.join(backupRoot, 'hurt'), { 'project.json': '{nope' })
    wallpapers.set('hurt', { ...base, id: 'hurt', source: 'backup', localPath: path.join(backupRoot, 'hurt'), backedUp: true })
    expect(await backup.scanBackupFolder()).toMatchObject({ removed: 1, corrupted: ['hurt'] })
    expect([...wallpapers.keys()]).toEqual(['hurt'])
  })

  it('does not take the workshop folder for a backup of itself', async () => {
    fs.rmdirSync(backupRoot)
    fs.symlinkSync(path.dirname(source), backupRoot)
    wallpapers.set('123', { ...base, id: '123', source: 'workshop', localPath: source })
    expect((await backup.scanBackupFolder()).linked).toBe(0)
    wallpapers.set('123', { ...wallpapers.get('123')!, backedUp: true, backupDir: dest() })
    expect((await backup.scanBackupFolder()).unlinked).toBe(1)
    expect(wallpapers.get('123')?.backedUp).toBe(false)
  })

  it('does not lower a rating', async () => {
    writeFiles(path.join(backupRoot, 'tagged'), { 'project.json': '{"contentrating":"Everyone","tags":["Mature"]}' })
    writeFiles(path.join(backupRoot, 'live'), { 'project.json': '{"contentrating":"Everyone"}' })
    wallpapers.set('live', { ...base, id: 'live', source: 'backup', localPath: path.join(tmp, 'old', 'live'), contentRating: 'mature' })
    await backup.scanBackupFolder()
    expect(wallpapers.get('tagged')?.contentRating).toBe('mature')
    expect(wallpapers.get('live')?.contentRating).toBe('mature')
  })

  it('reads the file sizes again', async () => {
    writeFiles(path.join(backupRoot, 'sized'), { 'project.json': '{"type":"video","file":"a.mp4"}', 'a.mp4': '12345' })
    const local = path.join(tmp, 'local-copy')
    writeFiles(local, { 'project.json': '{"type":"video","file":"a.mp4"}', 'a.mp4': '1234567' })
    wallpapers.set('sized', { ...base, id: 'sized', source: 'backup', localPath: path.join(backupRoot, 'sized'), backedUp: true, fileSize: 1 })
    wallpapers.set('123', { ...base, id: '123', source: 'local', localPath: local, fileSize: 99999 })
    await backup.scanBackupFolder()
    const jsonSize = fs.statSync(path.join(local, 'project.json')).size
    expect(wallpapers.get('sized')?.fileSize).toBe(jsonSize + 5)
    expect(wallpapers.get('123')?.fileSize).toBe(jsonSize + 7)
  })

  it('re-imports a backup entry that pointed at a folder in the old backup location', async () => {
    writeFiles(path.join(backupRoot, 'moved'), { 'project.json': '{}' })
    fs.mkdirSync(path.join(tmp, 'old-backups'))
    wallpapers.set('moved', { ...base, id: 'moved', source: 'backup', localPath: path.join(tmp, 'old-backups', 'moved'), backedUp: true, fileSize: 1, volumeOverride: 25, propertyOverrides: { speed: '2' }, downloadFailed: true })
    const result = await backup.scanBackupFolder()
    expect(result.removed).toBe(0)
    expect(result.imported).toBe(1)
    expect(wallpapers.get('moved')).toMatchObject({ localPath: path.join(backupRoot, 'moved'), volumeOverride: 25, propertyOverrides: { speed: '2' } })
    expect(wallpapers.get('moved')?.downloadFailed).toBeUndefined()
  })

  it('fixes the thumbnail of a backup entry that still points into the deleted workshop folder', async () => {
    writeFiles(path.join(backupRoot, 'unsubbed'), { 'project.json': '{"preview":"preview.gif"}', 'preview.gif': 'gif' })
    const gone = path.join(tmp, 'workshop', 'unsubbed', 'preview.gif')
    wallpapers.set('unsubbed', { ...base, id: 'unsubbed', source: 'backup', localPath: path.join(backupRoot, 'unsubbed'), backedUp: true, fileSize: 1, previewLocal: gone })
    const result = await backup.scanBackupFolder()
    expect(result.previewsFixed).toBe(1)
    expect(wallpapers.get('unsubbed')?.previewLocal).toBe(path.join(backupRoot, 'unsubbed', 'preview.gif'))
    expect((await backup.scanBackupFolder()).previewsFixed).toBe(0)
  })

  it('fixes the thumbnail of a workshop entry whose preview file changed name', async () => {
    writeFiles(source, { 'project.json': '{"preview":"Preview.GIF"}', 'preview.gif': 'gif' })
    wallpapers.set('123', { ...base, id: '123', source: 'workshop', localPath: source, fileSize: 1, previewLocal: path.join(source, 'preview.jpg') })
    const result = await backup.scanBackupFolder()
    expect(result.previewsFixed).toBe(1)
    expect(wallpapers.get('123')?.previewLocal).toBe(path.join(source, 'preview.gif'))
  })

  it('drops a custom thumbnail whose file is gone', async () => {
    writeFiles(source, { 'project.json': '{"preview":"preview.jpg"}', 'preview.jpg': 'jpg' })
    const preview = path.join(source, 'preview.jpg')
    wallpapers.set('123', { ...base, id: '123', source: 'workshop', localPath: source, previewLocal: preview, customPreview: path.join(tmp, 'thumbs', 'gone.png') })
    expect((await backup.scanBackupFolder()).previewsFixed).toBe(1)
    expect(wallpapers.get('123')?.customPreview).toBeUndefined()
    expect(wallpapers.get('123')?.previewLocal).toBe(preview)
  })

  it('leaves the preview of an entry on an unmounted drive alone', async () => {
    const gone = path.join(tmp, 'unmounted', '123', 'preview.jpg')
    wallpapers.set('123', { ...base, id: '123', source: 'local', localPath: path.dirname(gone), previewLocal: gone })
    expect((await backup.scanBackupFolder()).previewsFixed).toBe(0)
    expect(wallpapers.get('123')?.previewLocal).toBe(gone)
  })

  it('does not take a preview that names a file outside the folder', async () => {
    writeFiles(path.join(tmp, 'outside'), { 'secret.png': 'png' })
    writeFiles(source, { 'project.json': '{"preview":"../../outside/secret.png"}' })
    const meta = { ...base, id: '123', source: 'workshop' as const, localPath: source }
    expect(await backup.previewInBackup(meta, source)).toBeUndefined()
    writeFiles(source, { 'preview.png': 'png' })
    expect(await backup.previewInBackup(meta, source)).toBe(path.join(source, 'preview.png'))
  })

  it('moves the preview into the backup folder', async () => {
    writeFiles(source, { 'project.json': '{"preview":"preview.jpg"}', 'preview.jpg': 'jpg' })
    const dir = await backup.backupWallpaper('123', source, win)
    const meta = { ...base, id: '123', source: 'workshop' as const, localPath: source, previewLocal: path.join(source, 'preview.jpg') }
    expect(await backup.previewInBackup(meta, dir)).toBe(path.join(dir, 'preview.jpg'))
  })

  it('keeps a workshop entry linked when its backup differs from the workshop copy', async () => {
    const dir = await backup.backupWallpaper('123', source, win)
    wallpapers.set('123', { ...base, id: '123', source: 'workshop', localPath: source, backedUp: true, backupDir: dir })
    writeFiles(source, { 'scene.pkg': 'updated-by-the-author', 'materials/b.tex': 'bbbb' })
    const result = await backup.scanBackupFolder()
    expect(result.unlinked).toBe(0)
    expect(result.corrupted).toEqual([])
    expect(wallpapers.get('123')?.backedUp).toBe(true)
  })

  it('links an unlinked workshop entry to an older backup', async () => {
    const dir = await backup.backupWallpaper('123', source, win)
    wallpapers.set('123', { ...base, id: '123', source: 'workshop', localPath: source, backedUp: false })
    writeFiles(source, { 'scene.pkg': 'updated-by-the-author' })
    const result = await backup.scanBackupFolder()
    expect(result.linked).toBe(1)
    expect(wallpapers.get('123')).toMatchObject({ backedUp: true, backupDir: dir })
  })

  it('links the entries to backups that were moved to the current folder', async () => {
    writeFiles(dest(), { 'project.json': '{}', 'a.pkg': 'p' })
    const oldPlace = path.join(tmp, 'old backups', '123')
    wallpapers.set('123', { ...base, id: '123', source: 'workshop', localPath: source, backedUp: true, backupDir: oldPlace })
    await backup.scanBackupFolder()
    expect(wallpapers.get('123')).toMatchObject({ backedUp: true, backupDir: dest(), localPath: source })

    writeFiles(oldPlace, { 'project.json': '{}', 'a.pkg': 'p' })
    wallpapers.set('123', { ...wallpapers.get('123')!, backupDir: oldPlace })
    await backup.scanBackupFolder()
    expect(wallpapers.get('123')?.backupDir).toBe(oldPlace)
  })

  it('flags a backup that is older than the workshop copy', async () => {
    const dir = await backup.backupWallpaper('123', source, win)
    wallpapers.set('123', { ...base, id: '123', source: 'workshop', localPath: source, backedUp: true, backupDir: dir })
    writeFiles(source, { 'shaders/blobsSM40/abc.dxs': 'blob' })
    await backup.checkOutdatedBackups()
    expect(wallpapers.get('123')?.backupOutdated).toBeFalsy()

    writeFiles(source, { 'scene.pkg': 'updated-by-the-author' })
    fs.utimesSync(source, new Date(), new Date(Date.now() + 5000))
    expect(await backup.checkOutdatedBackups()).toBe(true)
    expect(wallpapers.get('123')?.backupOutdated).toBe(true)

    await backup.backupWallpaper('123', source, win)
    fs.utimesSync(source, new Date(), new Date(Date.now() + 10000))
    await backup.checkOutdatedBackups()
    expect(wallpapers.get('123')?.backupOutdated).toBe(false)
  })

  it('unlinks a workshop entry whose backup lost its project.json', async () => {
    const dir = await backup.backupWallpaper('123', source, win)
    wallpapers.set('123', { ...base, id: '123', source: 'workshop', localPath: source, backedUp: true, backupDir: dir })
    fs.rmSync(path.join(dir, 'project.json'))
    const result = await backup.scanBackupFolder()
    expect(result.unlinked).toBe(1)
    expect(result.corrupted).toEqual(['123'])
    expect(wallpapers.get('123')?.backedUp).toBe(false)
  })

})
