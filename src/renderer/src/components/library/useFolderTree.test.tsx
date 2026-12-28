// @vitest-environment jsdom
import { act, waitFor } from '@testing-library/react'
import type { MouseEvent } from 'react'
import { beforeEach, describe, expect, it } from 'vitest'
import { installElectronApi, type FakeElectronApi } from '../../test-utils/electronApi'
import { renderHookWithProviders } from '../../test-utils/render'
import { useFolderTree } from './useFolderTree'

let fake: FakeElectronApi

const folders = [
  { id: 'a', title: 'A', items: [] },
  { id: 'b', title: 'B', items: [], parentId: 'a' },
  { id: 'c', title: 'C', items: [] }
]

const mouse = (extra: Record<string, unknown> = {}) => ({ preventDefault: () => undefined, defaultPrevented: false, clientX: 5, clientY: 6, ...extra }) as unknown as MouseEvent

async function setup() {
  const view = renderHookWithProviders(() => useFolderTree())
  await waitFor(() => { expect(view.result.current.folders).toHaveLength(3) })
  return view
}

beforeEach(() => {
  localStorage.clear()
  fake = installElectronApi({ folders: { getAll: folders, cleanup: { removed: 2 } }, config: { pickFile: '/c.json', importWE: { folders: 3, playlists: 1, report: { skipped: 0, missingIds: [], unmatched: 0, neverTitles: [], repeatTitles: [] } } } })
})

describe('useFolderTree', () => {
  it('lists the folders and the ones directly under the open one', async () => {
    const { result } = await setup()
    expect(result.current.gridFolders.map((f) => f.id)).toEqual(['a', 'c'])
    act(() => { result.current.selectFolder('b') })
    expect(result.current.activeFolder).toBe('b')
    expect(result.current.activeParent).toBe('a')
    expect(result.current.activeParentTitle).toBe('A')
    expect(result.current.activeFolderTitle).toBe('B')
    expect(result.current.openFolders).toContain('a')
  })

  it('forgets an open folder that no longer exists', async () => {
    localStorage.setItem('we-library-folder', JSON.stringify('gone'))
    const { result } = await setup()
    await waitFor(() => { expect(result.current.activeFolder).toBeNull() })
  })

  it('opens and closes folders in the tree', async () => {
    const { result } = await setup()
    act(() => { result.current.toggleFolderOpen('a') })
    expect(result.current.openFolders).toEqual(['a'])
    act(() => { result.current.toggleFolderOpen('a') })
    expect(result.current.openFolders).toEqual([])
  })

  it('creates a folder inside another and opens the parent', async () => {
    const { result } = await setup()
    act(() => { result.current.startCreatingFolder('a') })
    expect(result.current.creatingIn).toEqual({ parentId: 'a' })
    act(() => { result.current.setNewFolderName('  New ') })
    await act(async () => { await result.current.handleCreateFolderSubmit() })
    expect(fake.api.folders.create).toHaveBeenCalledWith('New', 'a')
    expect(result.current.creatingIn).toBeNull()
  })

  it('does not create a folder without a name', async () => {
    const { result } = await setup()
    act(() => { result.current.startCreatingFolder(null) })
    await act(async () => { await result.current.handleCreateFolderSubmit() })
    expect(fake.api.folders.create).not.toHaveBeenCalled()
  })

  it('renames, ignoring an empty name', async () => {
    const { result } = await setup()
    act(() => { result.current.setRenamingId('a'); result.current.setRenameValue('  ') })
    await act(async () => { await result.current.handleRename('a') })
    expect(fake.api.folders.rename).not.toHaveBeenCalled()
    act(() => { result.current.setRenameValue(' Renamed ') })
    await act(async () => { await result.current.handleRename('a') })
    expect(fake.api.folders.rename).toHaveBeenCalledWith('a', 'Renamed')
    expect(result.current.renamingId).toBeNull()
  })

  it('opens the parent of a folder that is renamed', async () => {
    const { result } = await setup()
    act(() => { result.current.startRenaming(folders[1]) })
    expect(result.current.renamingId).toBe('b')
    expect(result.current.renameValue).toBe('B')
    expect(result.current.openFolders).toEqual(['a'])
  })

  it('moves up to the parent when the open folder is deleted', async () => {
    const { result } = await setup()
    act(() => { result.current.selectFolder('b') })
    act(() => { result.current.setFolderMenu({ folder: folders[1], x: 0, y: 0 }) })
    await act(async () => { await result.current.handleDeleteFolder('b') })
    expect(fake.api.folders.delete).toHaveBeenCalledWith('b')
    expect(result.current.activeFolder).toBe('a')
    expect(result.current.folderMenu).toBeNull()
  })

  it('opens the folder and blank menus where the pointer is, unless another handler took the click', async () => {
    const { result } = await setup()
    act(() => { result.current.openFolderMenu(mouse(), folders[0]) })
    expect(result.current.folderMenu).toMatchObject({ x: 5, y: 6 })
    act(() => { result.current.openBlankMenu(mouse({ defaultPrevented: true }), null) })
    expect(result.current.blankMenu).toBeNull()
    act(() => { result.current.openBlankMenu(mouse(), 'a') })
    expect(result.current.blankMenu).toEqual({ x: 5, y: 6, parentId: 'a' })
  })

  it('imports a Wallpaper Engine config and says what it found', async () => {
    const { result } = await setup()
    await act(async () => { await result.current.handleImportWEConfig() })
    expect(fake.api.config.importWE).toHaveBeenCalledWith('/c.json')
    expect(result.current.importStatus).toContain('3')
  })

  it('does nothing when no config file is picked, and shows an import error', async () => {
    const { result } = await setup()
    fake.api.config.pickFile.mockResolvedValueOnce(null)
    await act(async () => { await result.current.handleImportWEConfig() })
    expect(fake.api.config.importWE).not.toHaveBeenCalled()
    fake.api.config.importWE.mockRejectedValueOnce(new Error('bad json'))
    await act(async () => { await result.current.handleImportWEConfig() })
    expect(result.current.importStatus).toContain('bad json')
  })

  it('cleans up the folders and reports how many items went', async () => {
    const { result } = await setup()
    await act(async () => { await result.current.handleCleanupFolders() })
    expect(result.current.importStatus).toContain('2')
    fake.api.folders.cleanup.mockResolvedValueOnce({ removed: 0 })
    await act(async () => { await result.current.handleCleanupFolders() })
    expect(result.current.importStatus).not.toContain('2')
  })
})
