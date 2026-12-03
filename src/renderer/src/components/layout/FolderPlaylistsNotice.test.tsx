// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { installElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import FolderPlaylistsNotice from './FolderPlaylistsNotice'

const report = { kind: 'wallpaper-engine', imported: [], skipped: 0, already: 0, missingIds: [], unmatched: 0, neverTitles: [], repeatTitles: [] }
const found = [{ folderId: 'a', title: 'Evenings', count: 12, exists: false }]

describe('FolderPlaylistsNotice', () => {
  beforeEach(() => { localStorage.clear() })

  it('offers to restore and goes away afterwards', async () => {
    const fake = installElectronApi({ playlist: { findFolderPlaylists: found, restoreFolderPlaylists: { removed: 1, report } } })
    renderWithProviders(<FolderPlaylistsNotice />)
    fireEvent.click(await screen.findByText('Restore as playlists'))
    expect(screen.getByText('Evenings')).toBeTruthy()
    expect(fake.api.playlist.restoreFolderPlaylists).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Restore'))
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull() })
    expect(fake.api.playlist.restoreFolderPlaylists).toHaveBeenCalledWith(false)
    expect(screen.queryByText('Restore as playlists')).toBeNull()
  })

  it('deletes the folders only when switched on', async () => {
    const fake = installElectronApi({ playlist: { findFolderPlaylists: found, restoreFolderPlaylists: { removed: 1, report } } })
    renderWithProviders(<FolderPlaylistsNotice />)
    fireEvent.click(await screen.findByText('Restore as playlists'))
    fireEvent.click(screen.getByRole('switch'))
    fireEvent.click(screen.getByText('Restore'))
    await waitFor(() => { expect(fake.api.playlist.restoreFolderPlaylists).toHaveBeenCalledWith(true) })
  })

  it('does not ask once it was dismissed', () => {
    localStorage.setItem('we-folder-playlists-dismissed', 'true')
    const fake = installElectronApi({ playlist: { findFolderPlaylists: found } })
    renderWithProviders(<FolderPlaylistsNotice />)
    expect(fake.api.playlist.findFolderPlaylists).not.toHaveBeenCalled()
  })
})
