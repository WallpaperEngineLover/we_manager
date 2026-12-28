import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { WallpaperMeta } from '@shared/types'

const dialogMock = vi.hoisted(() => ({ response: 0 }))

vi.mock('electron', () => ({
  BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [] },
  dialog: { showMessageBox: async () => ({ response: dialogMock.response }) }
}))
vi.mock('../utils/paths', () => ({ getWorkshopPath: () => path.join(root, 'workshop') }))
vi.mock('../i18n', () => ({ t: (key: string) => key }))

const { ensureDependencyInstalled, setDependencyInstaller } = await import('./dependency.service')

let root = ''
const copy = vi.fn<(id: string, from: string, to: string) => Promise<void>>(async () => {})

function preset(): WallpaperMeta {
  const dir = path.join(root, '100')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ dependency: 200 }))
  return { id: '100', title: 'Preset', localPath: dir } as WallpaperMeta
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'wem-dependency-'))
  dialogMock.response = 0
  copy.mockClear()
})

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true })
})

describe('ensureDependencyInstalled after "Install now"', () => {
  it('lets the wallpaper go ahead when the files of the item are in place already', async () => {
    setDependencyInstaller(async () => true, copy)
    await expect(ensureDependencyInstalled(preset())).resolves.toBeUndefined()
  })

  it('asks to apply again when the download has only just started', async () => {
    setDependencyInstaller(async () => false, copy)
    await expect(ensureDependencyInstalled(preset())).rejects.toThrow('dependency.downloading')
  })

  it('goes ahead without installing on "Apply anyway"', async () => {
    const installer = vi.fn<(id: string) => Promise<boolean>>(async () => false)
    setDependencyInstaller(installer, copy)
    dialogMock.response = 1
    await expect(ensureDependencyInstalled(preset())).resolves.toBeUndefined()
    expect(installer).not.toHaveBeenCalled()
  })
})

describe('a base that is installed in the Workshop folder but not beside the preset', () => {
  const installer = vi.fn<(id: string) => Promise<boolean>>(async () => false)

  beforeEach(() => {
    installer.mockClear()
    setDependencyInstaller(installer, copy)
    fs.mkdirSync(path.join(root, 'workshop', '200'), { recursive: true })
    fs.writeFileSync(path.join(root, 'workshop', '200', 'project.json'), '{}')
  })

  it('is copied beside it, and the preset goes ahead', async () => {
    await expect(ensureDependencyInstalled(preset())).resolves.toBeUndefined()
    expect(copy).toHaveBeenCalledWith('200', path.join(root, 'workshop', '200'), path.join(root, '200'))
    expect(installer).not.toHaveBeenCalled()
  })

  it('is left where it is on "Cancel" and "Apply anyway"', async () => {
    dialogMock.response = 2
    await expect(ensureDependencyInstalled(preset())).rejects.toThrow('dependency.notApplied')
    dialogMock.response = 1
    await expect(ensureDependencyInstalled(preset())).resolves.toBeUndefined()
    expect(copy).not.toHaveBeenCalled()
  })

  it('never replaces a folder that is already there', async () => {
    fs.mkdirSync(path.join(root, '200'))
    await expect(ensureDependencyInstalled(preset())).rejects.toThrow('dependency.notApplied')
    expect(copy).not.toHaveBeenCalled()
  })
})
