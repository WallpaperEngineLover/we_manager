// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Playlist } from '@shared/types'
import { installElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import PlaylistListPanel from './PlaylistListPanel'

const playlist = { id: 'pl', title: 'Mix', items: [] } as unknown as Playlist
const order = { order: [], move: vi.fn<(id: string) => void>(), sortItems: <T,>(items: T[]) => items }

function setup(answers: Record<string, unknown>) {
  const fake = installElectronApi({ playlist: answers })
  const select = vi.fn<(id: string | null) => void>()
  renderWithProviders(
    <PlaylistListPanel playlists={[playlist]} playlistOrder={order} playbackStates={[]} activePlaylistId={null} setActivePlaylistId={select} />
  )
  return { fake, select }
}

const imported = { kind: 'wallpaper-engine', imported: [{ id: 'new', title: 'A', count: 2 }], skipped: 0, missingIds: [], unmatched: 0, neverTitles: [], repeatTitles: [] }

describe('playlist import and export', () => {
  it('opens the first imported playlist and stays quiet when nothing was left out', async () => {
    const { select } = setup({ importFile: imported })
    fireEvent.click(screen.getByTitle(/Import playlists/))
    await waitFor(() => { expect(select).toHaveBeenCalledWith('new') })
    expect(await screen.findByText('Imported: A')).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('reports what was left out and copies the missing ids', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText }, languages: ['en'] })
    setup({ importFile: { ...imported, missingIds: ['5', '6'] } })
    fireEvent.click(screen.getByTitle(/Import playlists/))
    fireEvent.click(await screen.findByText('Copy missing IDs'))
    await waitFor(() => { expect(writeText).toHaveBeenCalledWith('5\n6') })
    fireEvent.click(screen.getByText('Close'))
    expect(screen.queryByRole('dialog')).toBeNull()
    vi.unstubAllGlobals()
  })

  it('exports in the format picked from the menu', async () => {
    const { fake } = setup({ exportFile: { format: 'wallpaper-engine', path: '/c.json', title: 'Mix', leftOut: 0, backup: '/c.json.backup' } })
    fireEvent.click(screen.getByTitle('Export playlist'))
    fireEvent.click(screen.getByText('Into a Wallpaper Engine config.json...'))
    expect(fake.api.playlist.exportFile).toHaveBeenCalledWith('pl', 'wallpaper-engine')
    expect(await screen.findByText(/The previous file is kept as \/c.json.backup/)).toBeTruthy()
  })
})
