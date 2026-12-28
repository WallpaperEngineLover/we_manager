// @vitest-environment jsdom
import { act, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { installElectronApi, type FakeElectronApi } from '../../test-utils/electronApi'
import { renderHookWithProviders } from '../../test-utils/render'
import { useLibraryJobs } from './useLibraryJobs'

let fake: FakeElectronApi

const wp = (id: string, source = 'workshop') => ({ id, source }) as never

function setup(selected: string[] = [], unavailable: unknown[] = []) {
  return renderHookWithProviders(() =>
    useLibraryJobs({ wallpapers: [wp('1'), wp('2'), wp('3', 'local')], selectedIds: new Set(selected), unavailableNotBackedUp: unavailable as never })
  )
}

beforeEach(() => {
  fake = installElectronApi({
    backup: { selection: { backedUp: 1, alreadyBackedUp: 0, failed: 0, unsubscribed: 0 }, scan: { imported: 2, linked: 1, removed: 0, unlinked: 0, previewsFixed: 0, corrupted: [] } },
    library: { scan: { imported: 4, removed: 0 }, checkUnavailable: { checked: 10, unavailable: 2, failed: false } },
    steam: { verify: { checked: 5, skipped: 0, damaged: [] } }
  })
})

describe('useLibraryJobs', () => {
  it('backs up only the selected workshop wallpapers', async () => {
    const { result } = setup(['1', '3'])
    act(() => { result.current.handleBackupSelection() })
    await waitFor(() => { expect(fake.api.backup.selection).toHaveBeenCalledWith(['1']) })
    await waitFor(() => { expect(result.current.runningTasks.size).toBe(0) })
  })

  it('says so when the selection has nothing to back up, and does nothing without a selection', async () => {
    const { result } = setup(['3'])
    act(() => { result.current.handleBackupSelection() })
    await waitFor(() => { expect(result.current.statusLine).toBeTruthy() })
    expect(fake.api.backup.selection).not.toHaveBeenCalled()
    const empty = setup([])
    act(() => { empty.result.current.handleBackupSelection() })
    expect(fake.api.backup.selection).not.toHaveBeenCalled()
  })

  it('backs up all unavailable wallpapers that have no backup yet', async () => {
    const { result } = setup([], [wp('8'), wp('9')])
    act(() => { result.current.handleBackupAllUnavailable() })
    await waitFor(() => { expect(fake.api.backup.selection).toHaveBeenCalledWith(['8', '9']) })
    const none = setup([], [])
    act(() => { none.result.current.handleBackupAllUnavailable() })
    expect(fake.api.backup.selection).toHaveBeenCalledTimes(1)
  })

  it('shows a running task and the summary of a backup scan', async () => {
    fake.api.backup.scan.mockResolvedValueOnce({ imported: 2, linked: 1, removed: 1, unlinked: 1, previewsFixed: 3, corrupted: ['a', 'b'] })
    const { result } = setup()
    act(() => { result.current.handleScanBackups() })
    act(() => { result.current.handleScanBackups() })
    expect(fake.api.backup.scan).toHaveBeenCalledTimes(1)
    expect(result.current.runningTasks.has('scan-backups')).toBe(true)
    await waitFor(() => { expect(result.current.runningTasks.size).toBe(0) })
    expect(result.current.statusLine).toContain('a, b')
    act(() => { result.current.clearStatus() })
    await waitFor(() => { expect(result.current.statusLine).toBeFalsy() })
  })

  it('says why a task failed', async () => {
    fake.api.backup.scan.mockRejectedValueOnce(new Error('EACCES: permission denied'))
    const { result } = setup()
    act(() => { result.current.handleScanBackups() })
    await waitFor(() => { expect(result.current.statusLine).toContain('EACCES') })
    expect(result.current.runningTasks.size).toBe(0)
  })

  it('scans the library and refreshes the tags', async () => {
    const { result, client } = setup()
    client.setQueryData(['library', 'tags'], ['x'])
    for (const key of ['playlists', 'folders']) client.setQueryData([key], [])
    act(() => { result.current.handleScan() })
    await waitFor(() => { expect(fake.api.library.scan).toHaveBeenCalled() })
    await waitFor(() => { expect(client.getQueryState(['library', 'tags'])?.isInvalidated).toBe(true) })
    for (const key of ['playlists', 'folders']) expect(client.getQueryState([key])?.isInvalidated).toBe(true)
    await waitFor(() => { expect(result.current.statusLine).toBeTruthy() })
    const first = result.current.statusLine
    fake.api.library.scan.mockResolvedValueOnce({ imported: 1, removed: 3 })
    act(() => { result.current.handleScan() })
    await waitFor(() => { expect(result.current.statusLine).not.toBe(first) })
  })

  it('reports the unavailable check, or that Steam gave no answer', async () => {
    const { result } = setup()
    act(() => { result.current.handleCheckUnavailable() })
    await waitFor(() => { expect(result.current.statusLine).toContain('10') })
    fake.api.library.checkUnavailable.mockResolvedValueOnce({ failed: true })
    act(() => { result.current.handleCheckUnavailable() })
    await waitFor(() => { expect(fake.api.library.checkUnavailable).toHaveBeenCalledTimes(2) })
  })

  it('verifies all files', async () => {
    const { result } = setup()
    act(() => { result.current.handleVerifyFiles() })
    await waitFor(() => { expect(fake.api.steam.verify).toHaveBeenCalledWith(undefined) })
  })

  it('shows the live progress of a running backup', async () => {
    const { result } = setup()
    await waitFor(() => { expect(fake.api.on.backupProgress).toHaveBeenCalled() })
    act(() => { fake.emit('backupProgress', { itemId: '1', status: 'copying', percentage: 50, action: 'copy' }) })
    expect(result.current.liveProgress).toContain('50')
    act(() => { fake.emit('backupProgress', { itemId: '1', status: 'done', percentage: 100 }) })
    expect(result.current.liveProgress).toBeNull()
  })
})
