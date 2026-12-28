// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Playlist, PlaylistItemPatch, WallpaperMeta } from '@shared/types'
import { installElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import PlaylistItemsList from './PlaylistItemsList'

const playlist = { id: 'pl', title: 'Mix', settings: { defaultDurationSec: 60, defaultVolume: 50 }, items: [{ wallpaperId: 'a' }, { wallpaperId: 'b' }, { wallpaperId: '999' }] } as unknown as Playlist
const byId = new Map([['a', { id: 'a', title: 'Ocean Waves', type: 'scene', source: 'workshop', tags: [] }], ['b', { id: 'b', title: 'Night City', type: 'video', source: 'workshop', tags: [] }]] as unknown as [string, WallpaperMeta][])

const noop = async () => undefined

function type(value: string) {
  fireEvent.change(screen.getByPlaceholderText('Search this playlist...'), { target: { value } })
}

function setup(onUpdateItem: (id: string, patch: PlaylistItemPatch) => Promise<undefined> = noop) {
  installElectronApi()
  const move = vi.fn<(fromId: string, toId: string, after: boolean) => Promise<void>>(noop)
  renderWithProviders(
    <PlaylistItemsList playlist={playlist} mode="timer" wallpaperById={byId} isPlaying={false} currentItemIds={new Set()}
      onOpenPicker={() => {}} onMoveItem={move} onPlayItem={noop}
      onRemoveItem={noop} onUpdateItem={onUpdateItem} onItemMenu={() => {}} onOpenDetail={() => {}} />
  )
  return move
}

describe('playlist search', () => {
  it('filters by title and keeps the position in the full playlist', () => {
    setup()
    type(' CITY ')
    expect(screen.queryByText('Ocean Waves')).toBeNull()
    expect(screen.getByText('2')).toBeTruthy()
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

describe('dragging an item', () => {
  it('moves it to the side of the row it is dropped on', () => {
    const move = setup()
    const row = (title: string) => screen.getByText(title).closest('[draggable]')!
    const dataTransfer = { setData: () => {}, effectAllowed: '' }
    fireEvent.dragStart(row('Night City'), { dataTransfer })
    fireEvent.dragOver(row('Ocean Waves'), { dataTransfer, clientY: -1 })
    fireEvent.drop(row('Ocean Waves'), { dataTransfer })
    expect(move).toHaveBeenCalledWith('b', 'a', false)
  })
})

describe('the seconds of an item', () => {
  it('are at least one, an empty field goes back to the default', () => {
    const update = vi.fn<(id: string, patch: PlaylistItemPatch) => Promise<undefined>>(noop)
    setup(update)
    const row = screen.getByText('Ocean Waves').closest<HTMLElement>('[draggable]')!
    for (const button of row.querySelectorAll('button')) {
      if (!screen.queryByPlaceholderText('60')) fireEvent.click(button)
    }
    const field = screen.getByPlaceholderText('60')
    const enter = (value: string) => {
      fireEvent.change(field, { target: { value } })
      fireEvent.blur(field)
    }
    fireEvent.change(field, { target: { value: '9' } })
    expect(update).not.toHaveBeenCalled()
    enter('0')
    expect(update).toHaveBeenLastCalledWith('a', { durationSec: 1 })
    enter('-5')
    expect(update).toHaveBeenLastCalledWith('a', { durationSec: 1 })
    enter('90')
    expect(update).toHaveBeenLastCalledWith('a', { durationSec: 90 })
  })
})

describe('playlist filters', () => {
  it('shows one type, keeps the position and resets', () => {
    setup()
    fireEvent.click(screen.getByText('Filters'))
    fireEvent.click(screen.getByLabelText('Video'))
    expect(screen.queryByText('Ocean Waves')).toBeNull()
    expect(screen.queryByText('999')).toBeNull()
    expect(screen.getByText('2')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Reset'))
    expect(screen.getByText('Ocean Waves')).toBeTruthy()
  })
})
