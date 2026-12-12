import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  libraries: [] as { path: string; name: string }[],
  backup: '' as string,
  workshop: '/steam/workshop/content/431960',
  shown: true,
  meta: { id: 'local-1', title: 'My scene', appliedCount: 2 } as { id: string; title: string; appliedCount?: number } | null
}))

const setExtraLibraries = vi.fn<(list: { path: string; name: string }[]) => void>((list) => { h.libraries = list })
const restartWatcher = vi.fn<() => void>()
const importLocalWallpaper = vi.fn<(folder: string, options?: { besideWorkshop?: boolean }) => Promise<typeof h.meta>>(async () => h.meta)
const updateWallpaper = vi.fn<(id: string, patch: { appliedCount: number; lastAppliedAt: number }) => void>()
const releasePlaylistScreen = vi.fn<(screen: string) => void>()
const showWallpaper = vi.fn<(meta: unknown, screen: undefined) => Promise<void>>(async () => undefined)

vi.mock('./config.service', () => ({
  getExtraLibraries: () => h.libraries,
  setExtraLibraries,
  getConfiguredBackupPath: () => h.backup
}))
vi.mock('./library.service', () => ({
  importLocalWallpaper,
  getWallpaper: () => h.meta,
  updateWallpaper
}))
vi.mock('./display.service', () => ({
  expandScreen: () => ['DP-1', 'DP-2'],
  isShownOn: () => h.shown,
  showWallpaper
}))
vi.mock('./playlist-player.service', () => ({ releasePlaylistScreen }))
vi.mock('./watcher.service', () => ({ restartWatcher }))
vi.mock('../utils/paths', () => ({ getWorkshopPath: () => h.workshop }))

let root: string

function makeWallpaper(name: string): string {
  const folder = path.join(root, 'projects', name)
  fs.mkdirSync(folder, { recursive: true })
  fs.writeFileSync(path.join(folder, 'project.json'), '{}')
  return folder
}

async function apply(folder: string) {
  const { applyEditorWallpaper } = await import('./editor-apply.service')
  return await applyEditorWallpaper(folder)
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'editor-apply-'))
  h.libraries = []
  h.backup = ''
  h.shown = true
  h.meta = { id: 'local-1', title: 'My scene', appliedCount: 2 }
  for (const fn of [setExtraLibraries, restartWatcher, importLocalWallpaper, updateWallpaper, releasePlaylistScreen, showWallpaper]) fn.mockClear()
})

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true })
})

describe('Apply Wallpaper from the editor', () => {
  it('lists the parent folder as a library, shows the wallpaper everywhere and counts the apply', async () => {
    const folder = makeWallpaper('scene')

    const result = await apply(folder)

    expect(result).toEqual({ id: 'local-1', title: 'My scene' })
    expect(h.libraries).toEqual([{ path: path.dirname(folder), name: 'Wallpaper Editor' }])
    expect(restartWatcher).toHaveBeenCalledTimes(1)
    expect(releasePlaylistScreen.mock.calls.map((c) => c[0])).toEqual(['DP-1', 'DP-2'])
    expect(showWallpaper).toHaveBeenCalledTimes(1)
    expect(updateWallpaper).toHaveBeenCalledWith('local-1', expect.objectContaining({ appliedCount: 3 }))
    expect(importLocalWallpaper).toHaveBeenCalledWith(folder, { besideWorkshop: true })
  })

  it('applies twice in a row without listing the library again', async () => {
    const folder = makeWallpaper('scene')

    await apply(folder)
    await apply(folder)

    expect(setExtraLibraries).toHaveBeenCalledTimes(1)
    expect(restartWatcher).toHaveBeenCalledTimes(1)
    expect(showWallpaper).toHaveBeenCalledTimes(2)
  })

  it('does not count an apply the engine did not show', async () => {
    h.shown = false

    await apply(makeWallpaper('scene'))

    expect(updateWallpaper).not.toHaveBeenCalled()
  })

  it('leaves a library that is the backup folder unlisted', async () => {
    const folder = makeWallpaper('scene')
    h.backup = path.dirname(folder)

    await apply(folder)

    expect(setExtraLibraries).not.toHaveBeenCalled()
  })

  it('reports an id collision instead of applying', async () => {
    h.meta = null

    await expect(apply(makeWallpaper('scene'))).rejects.toThrow('another entry already has its id')
    expect(showWallpaper).not.toHaveBeenCalled()
  })

  it('refuses a folder without project.json', async () => {
    const folder = path.join(root, 'empty')
    fs.mkdirSync(folder)

    await expect(apply(folder)).rejects.toThrow('not a wallpaper folder')
    expect(importLocalWallpaper).not.toHaveBeenCalled()
  })

  it('refuses a folder of the Steam Workshop content', async () => {
    h.workshop = path.join(root, 'workshop')
    const folder = path.join(h.workshop, '123')
    fs.mkdirSync(folder, { recursive: true })
    fs.writeFileSync(path.join(folder, 'project.json'), '{}')

    await expect(apply(folder)).rejects.toThrow('Steam Workshop')
    expect(setExtraLibraries).not.toHaveBeenCalled()
  })

  it('refuses a parent folder that is the home directory', async () => {
    const home = process.env.HOME
    process.env.HOME = root
    const folder = path.join(root, 'scene')
    fs.mkdirSync(folder)
    fs.writeFileSync(path.join(folder, 'project.json'), '{}')

    try {
      await expect(apply(folder)).rejects.toThrow('too broad')
    } finally {
      process.env.HOME = home
    }
    expect(setExtraLibraries).not.toHaveBeenCalled()
  })
})
