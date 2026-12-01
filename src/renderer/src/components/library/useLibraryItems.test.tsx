// @vitest-environment jsdom
import { waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import type { WallpaperFolder } from '@shared/types'
import { installElectronApi, type FakeElectronApi } from '../../test-utils/electronApi'
import { renderHookWithProviders } from '../../test-utils/render'
import { DEFAULT_STATE } from './libraryFilters'
import { useLibraryItems } from './useLibraryItems'

let fake: FakeElectronApi

const wp = (id: string, extra: Record<string, unknown> = {}) => ({ id, title: id, type: 'scene', source: 'workshop', tags: [], ...extra })
const folders: WallpaperFolder[] = [{ id: 'f1', title: 'F', items: ['1', 'ghost'] }]

function setup(extra: { filterState?: typeof DEFAULT_STATE; sortBy?: string; activeFolder?: string | null; type?: string } = {}) {
  return renderHookWithProviders(() =>
    useLibraryItems({
      filters: { sortBy: 'title', type: extra.type } as never,
      filterState: extra.filterState ?? DEFAULT_STATE,
      sortBy: (extra.sortBy ?? 'title') as never,
      folders,
      activeFolder: extra.activeFolder ?? null
    })
  )
}

beforeEach(() => {
  fake = installElectronApi({
    library: {
      getAll: (filters?: { type?: string }) =>
        [
          wp('1'),
          wp('2', { resolutions: ['1080p'], unavailable: true }),
          wp('3', { type: 'video', resolutions: ['1080p', '4k'], tags: ['Anime'] }),
          wp('4', { type: 'video', unavailable: true, backedUp: true }),
          wp('5', { type: 'video', unavailable: true })
        ].filter((w) => !filters?.type || w.type === filters.type),
      distinctTags: ['Anime']
    },
    steam: { getVotedIds: ['2'], getDislikedIds: [], getFavoriteIds: [] }
  })
})

describe('useLibraryItems', () => {
  it('loads the library and groups items by folder', async () => {
    const { result } = setup()
    await waitFor(() => { expect(result.current.allWallpapers).toHaveLength(5) })
    expect(result.current.folderCounts.get('f1')).toBe(1)
    expect(result.current.unsorted.map((w) => w.id)).toEqual(['2', '3', '4', '5'])
    expect(result.current.allWallpapersForView.map((w) => w.id)).toEqual(['2', '3', '4', '5'])
    await waitFor(() => { expect(result.current.availableTags).toEqual(['Anime']) })
  })

  it('shows the items of the open folder', async () => {
    const { result } = setup({ activeFolder: 'f1' })
    await waitFor(() => { expect(result.current.allWallpapers).toHaveLength(5) })
    expect(result.current.allWallpapersForView.map((w) => w.id)).toEqual(['1'])
  })

  it('counts resolutions, unavailable items and the state filters', async () => {
    const { result } = setup()
    await waitFor(() => { expect(result.current.allWallpapers).toHaveLength(5) })
    expect(result.current.resolutionCounts.get('1080p')).toBe(2)
    await waitFor(() => { expect(result.current.unavailableNotBackedUp.map((w) => w.id)).toEqual(['2', '5']) })
    expect(result.current.unavailableTotal).toBe(3)
    await waitFor(() => { expect(result.current.statusCounts.liked).toBe(1) })
  })

  it('counts unavailable items of the whole library whatever the filters hide', async () => {
    const { result } = setup({ type: 'scene', filterState: { ...DEFAULT_STATE, types: ['Scene'] } })
    await waitFor(() => { expect(result.current.allWallpapers).toHaveLength(2) })
    await waitFor(() => { expect(result.current.unavailableNotBackedUp.map((w) => w.id)).toEqual(['2', '5']) })
    expect(result.current.unavailableTotal).toBe(3)
  })

  it('applies the filters', async () => {
    const { result } = setup({ filterState: { ...DEFAULT_STATE, types: ['Video', 'Web'] } })
    await waitFor(() => { expect(result.current.allWallpapers).toHaveLength(5) })
    expect(result.current.filtered.map((w) => w.id)).toEqual(['3', '4', '5'])
  })

  it('asks for the durations when sorting by duration', async () => {
    setup({ sortBy: 'duration' })
    await waitFor(() => { expect(fake.api.library.probeDurations).toHaveBeenCalledWith(['2', '3', '4', '5']) })
  })

  it('reads the codec of videos when a codec filter is on', async () => {
    setup({ filterState: { ...DEFAULT_STATE, h264Only: true } })
    await waitFor(() => { expect(fake.api.library.probeDurations).toHaveBeenCalledWith(['3', '4', '5']) })
  })

  it('refreshes the library when a download ends', async () => {
    const { result, client } = setup()
    await waitFor(() => { expect(result.current.allWallpapers).toHaveLength(5) })
    await waitFor(() => { expect(fake.api.library.getAll).toHaveBeenCalledTimes(2) })
    await waitFor(() => { expect(fake.api.on.downloadProgress).toHaveBeenCalled() })
    fake.emit('downloadProgress', { itemId: '1', status: 'downloading', percentage: 5 })
    fake.emit('downloadProgress', { itemId: '1', status: 'completed', percentage: 100 })
    expect(client.isFetching()).toBe(0)
    await waitFor(() => { expect(fake.api.library.getAll).toHaveBeenCalledTimes(4) }, { timeout: 2000 })
  })
})
