import { describe, expect, it, vi } from 'vitest'
import { editUpload, type EditDeps } from './workshop-uploads'

function deps(over: Partial<EditDeps> = {}): EditDeps {
  return {
    ownIds: async () => ['11', '22'],
    localFolder: async () => '/lib/11',
    download: async () => 'started',
    launch: vi.fn<EditDeps['launch']>(async () => ({ ok: true })),
    ...over
  }
}

describe('editUpload', () => {
  it('opens an item of the own list on its folder with its id', async () => {
    const d = deps()
    await expect(editUpload('11', d)).resolves.toEqual({ ok: true, status: 'opened' })
    expect(d.launch).toHaveBeenCalledWith('/lib/11', '11')
  })

  it('refuses ids that are not numbers or not in the own list, and starts nothing', async () => {
    const d = deps()
    expect((await editUpload('1; rm', d)).status).toBe('failed')
    expect((await editUpload('99', d)).status).toBe('not-yours')
    expect(d.launch).not.toHaveBeenCalled()
  })

  it('fetches an item that is not on the disk and asks to try again while it downloads', async () => {
    const download = vi.fn<EditDeps['download']>(async () => 'started')
    const d = deps({ localFolder: async () => null, download })
    await expect(editUpload('22', d)).resolves.toEqual({ ok: false, status: 'downloading' })
    expect(download).toHaveBeenCalledWith('22')
    expect(d.launch).not.toHaveBeenCalled()
  })

  it('opens the item right away when the download was instant', async () => {
    const folders = [null, '/lib/22']
    const d = deps({ localFolder: async () => folders.shift() ?? null, download: async () => 'installed' })
    await expect(editUpload('22', d)).resolves.toEqual({ ok: true, status: 'opened' })
    expect(d.launch).toHaveBeenCalledWith('/lib/22', '22')
  })

  it('says so when the Workshop folder is locked and when there is no editor', async () => {
    expect((await editUpload('22', deps({ localFolder: async () => null, download: async () => 'locked' }))).status).toBe('locked')
    const missing = deps({ launch: async () => ({ ok: false, message: 'The wallpaper editor is not installed' }) })
    expect((await editUpload('11', missing)).status).toBe('no-editor')
  })
})
