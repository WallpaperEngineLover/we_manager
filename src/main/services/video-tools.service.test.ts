import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp' }, screen: { getAllDisplays: () => [] } }))

const wallpapers = new Map<string, Record<string, unknown>>()
const updates: { id: string; patch: Record<string, unknown> }[] = []

vi.mock('./library.service', async () => {
  const { readProjectJsonSync } = await import('../utils/projectJson')
  return {
    getAllWallpapers: () => [...wallpapers.values()],
    getDirSizeAsync: async () => 0,
    getWallpaper: (id: string) => wallpapers.get(id) ?? null,
    normalizeType: (raw?: string) => (raw?.toLowerCase() === 'video' ? 'video' : 'scene'),
    readProjectJson: readProjectJsonSync,
    refreshVideoProbe: () => {},
    updateWallpaper: (id: string, patch: Record<string, unknown>) => {
      updates.push({ id, patch })
      wallpapers.set(id, { ...wallpapers.get(id), ...patch })
    }
  }
})
vi.mock('../utils/fsync', async (original) => ({
  ...(await original<typeof import('../utils/fsync')>()),
  fsyncPath: () => Promise.resolve()
}))
vi.mock('./display.service', () => ({ getWallpapersInUse: () => new Set() }))
vi.mock('./config.service', () => ({
  getConfiguredWorkshopPath: () => null,
  getVideoToolSettings: () => ({})
}))
vi.mock('../i18n', () => ({ t: (key: string) => key }))

const { probeWallpaper } = await import('./video-tools.service')

let root: string

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'vt-'))
  wallpapers.clear()
  updates.length = 0
})

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true })
})

function backupFolder(id: string, project: Record<string, unknown>): string {
  const dir = path.join(root, 'backups', id)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify(project))
  return dir
}

describe('requireVideo through probeWallpaper', () => {
  it('reads the video name from project.json when the entry has none', async () => {
    const dir = backupFolder('1', { type: 'video', file: 'miko fox.mp4' })
    wallpapers.set('1', { id: '1', type: 'video', source: 'backup', localPath: dir, backedUp: true, downloading: false })
    const failure = await probeWallpaper('1').then(() => '', (err: Error) => err.message)
    expect(failure).not.toBe('optimize.errNotVideo')
    expect(updates).toEqual([{ id: '1', patch: { type: 'video', file: 'miko fox.mp4' } }])
  })

  it('takes the type from project.json when the entry says scene', async () => {
    const dir = backupFolder('5', { type: 'Video', file: 'a.mp4' })
    wallpapers.set('5', { id: '5', type: 'scene', source: 'backup', localPath: dir, file: 'a.mp4', downloading: true })
    const failure = await probeWallpaper('5').then(() => '', (err: Error) => err.message)
    expect(failure).not.toBe('optimize.errNotVideo')
    expect(updates).toEqual([{ id: '5', patch: { type: 'video', file: 'a.mp4' } }])
  })

  it('still refuses a wallpaper that is not a video', async () => {
    const dir = backupFolder('2', { type: 'scene', file: 'scene.json' })
    wallpapers.set('2', { id: '2', type: 'scene', source: 'backup', localPath: dir })
    await expect(probeWallpaper('2')).rejects.toThrow('optimize.errNotVideo')
  })

  it('refuses a video whose project.json names no file', async () => {
    const dir = backupFolder('3', { type: 'video' })
    wallpapers.set('3', { id: '3', type: 'video', source: 'backup', localPath: dir })
    await expect(probeWallpaper('3')).rejects.toThrow('optimize.errNotVideo')
    expect(updates).toEqual([])
  })

  it('keeps Steam managed entries out', async () => {
    const dir = backupFolder('4', { type: 'video', file: 'a.mp4' })
    wallpapers.set('4', { id: '4', type: 'video', source: 'workshop', localPath: dir, file: 'a.mp4' })
    await expect(probeWallpaper('4')).rejects.toThrow('optimize.errSteam')
  })
})
