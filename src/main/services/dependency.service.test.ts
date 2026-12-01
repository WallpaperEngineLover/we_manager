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
vi.mock('../i18n', () => ({ t: (key: string) => key }))

const { ensureDependencyInstalled, setDependencyInstaller } = await import('./dependency.service')

let root = ''

function preset(): WallpaperMeta {
  const dir = path.join(root, '100')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ dependency: 200 }))
  return { id: '100', title: 'Preset', localPath: dir } as WallpaperMeta
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'wem-dependency-'))
  dialogMock.response = 0
})

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true })
})

describe('ensureDependencyInstalled after "Install now"', () => {
  it('lets the wallpaper go ahead when the files of the item are in place already', async () => {
    setDependencyInstaller(async () => true)
    await expect(ensureDependencyInstalled(preset())).resolves.toBeUndefined()
  })

  it('asks to apply again when the download has only just started', async () => {
    setDependencyInstaller(async () => false)
    await expect(ensureDependencyInstalled(preset())).rejects.toThrow('dependency.downloading')
  })

  it('goes ahead without installing on "Apply anyway"', async () => {
    const installer = vi.fn<(id: string) => Promise<boolean>>(async () => false)
    setDependencyInstaller(installer)
    dialogMock.response = 1
    await expect(ensureDependencyInstalled(preset())).resolves.toBeUndefined()
    expect(installer).not.toHaveBeenCalled()
  })
})
