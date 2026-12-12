// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Playlist, WallpaperMeta } from '@shared/types'
import { installElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import PlaylistItemsList from './PlaylistItemsList'

const playlist = { id: 'pl', title: 'Mix', settings: { defaultDurationSec: 60, defaultVolume: 50 }, items: [{ wallpaperId: 'a' }, { wallpaperId: 'b' }, { wallpaperId: '999' }] } as unknown as Playlist
const byId = new Map([['a', { id: 'a', title: 'Ocean Waves', tags: [] }], ['b', { id: 'b', title: 'Night City', tags: [] }]] as unknown as [string, WallpaperMeta][])

const noop = async () => undefined

function type(value: string) {
  fireEvent.change(screen.getByPlaceholderText('Search this playlist...'), { target: { value } })
}

function setup() {
  installElectronApi()
  const dragStart = vi.fn<(index: number) => void>()
  renderWithProviders(
    <PlaylistItemsList playlist={playlist} mode="timer" wallpaperById={byId} isPlaying={false} currentItemIds={new Set()}
      onOpenPicker={() => {}} onDragStart={dragStart} onDragEnd={() => {}} onDragOver={() => {}} onDrop={noop} onPlayItem={noop}
      onRemoveItem={noop} onUpdateItem={noop} onItemMenu={() => {}} onOpenDetail={() => {}} />
  )
  return dragStart
}

describe('playlist search', () => {
  it('filters by title and keeps the position in the full playlist', () => {
    const dragStart = setup()
    type(' CITY ')
    expect(screen.queryByText('Ocean Waves')).toBeNull()
    expect(screen.getByText('2')).toBeTruthy()
    fireEvent.dragStart(screen.getByText('Night City').closest('[draggable]')!)
    expect(dragStart).toHaveBeenCalledWith(1)
  })

  it('finds a wallpaper without metadata by id and says when nothing matches', () => {
    setup()
    type('99')
    expect(screen.getByText('999')).toBeTruthy()
    type('zzz')
    expect(screen.getByText('No wallpapers found.')).toBeTruthy()
    type('')
    expect(screen.getByText('Ocean Waves')).toBeTruthy()
  })
})
