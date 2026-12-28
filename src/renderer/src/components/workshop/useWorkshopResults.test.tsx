// @vitest-environment jsdom
import { act, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { installElectronApi, type FakeElectronApi } from '../../test-utils/electronApi'
import { renderHookWithProviders } from '../../test-utils/render'
import { DEFAULT_STATE } from './workshopFilters'
import { useWorkshopResults } from './useWorkshopResults'

let fake: FakeElectronApi

const item = (id: string, extra: Record<string, unknown> = {}) => ({ publishedFileId: id, title: `item ${id}`, description: '', tags: [], creatorSteamId: 'a', fileSize: 1024 * 1024, ...extra })

const effective = { types: [], assetTypes: [], assetGenres: [], scriptTypes: [], ageRatings: [], resolutions: [], genres: [] }
function controls(extra: Record<string, unknown> = {}) {
  return {
    searchText: '', searchQuery: { requiredTerms: [], excludeTerms: [] }, steamSearchText: '', queryType: 'trend', activeSource: 'all',
    trendWindow: null, publishedRange: null, filters: DEFAULT_STATE, effective, steamTags: [], ...extra
  } as never
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  fake = installElectronApi({
    config: { get: { ignoredCreators: ['bad'] } },
    library: { getAll: [{ id: '1', localPath: '/w/1' }, { id: '2', downloading: true }] },
    steam: { getVotedIds: [], getDislikedIds: [], getFavoriteIds: [] },
    workshop: { query: { items: [item('1'), item('2'), item('3', { creatorSteamId: 'bad' })], totalResults: 3 } }
  })
})

describe('useWorkshopResults', () => {
  it('loads the first page and works out what is already in the library', async () => {
    const { result } = renderHookWithProviders(() => useWorkshopResults(null, controls()))
    await waitFor(() => { expect(result.current.allItems).toHaveLength(3) })
    expect(result.current.playableSet.has('1')).toBe(true)
    expect(result.current.itemById.get('2')?.title).toBe('item 2')
    expect(result.current.totalResults).toBe(3)
  })

  it('keeps ignored creators off the page, or shows them at the end', async () => {
    const { result } = renderHookWithProviders(() => useWorkshopResults(null, controls()))
    await waitFor(() => { expect(result.current.paginatedItems).toHaveLength(2) })
    expect(result.current.pageIgnoredItems.map((i) => i.publishedFileId)).toEqual(['3'])
    act(() => { result.current.setShowIgnored(true) })
    await waitFor(() => { expect(result.current.paginatedItems.map((i) => i.publishedFileId)).toEqual(['1', '2', '3']) })
  })

  it('asks the creator endpoint for a creator page', async () => {
    fake.api.workshop.queryByCreator.mockResolvedValue({ items: [item('9')], totalResults: 1 })
    const { result } = renderHookWithProviders(() => useWorkshopResults('777', controls()))
    await waitFor(() => { expect(result.current.allItems).toHaveLength(1) })
    expect(fake.api.workshop.queryByCreator).toHaveBeenCalledWith('777', expect.objectContaining({ page: 1, queryType: 'trend' }))
    expect(fake.api.workshop.query).not.toHaveBeenCalled()
  })

  it('searches the subscriptions and a creator page itself, and leaves the whole Workshop to Steam', async () => {
    fake.api.workshop.queryByCreator.mockResolvedValue({ items: [item('8'), item('9')], totalResults: 2 })
    const search = { steamSearchText: 'nothing 2 8' }
    const all = renderHookWithProviders(() => useWorkshopResults(null, controls(search)))
    await waitFor(() => { expect(all.result.current.tagFiltered).toHaveLength(3) })
    const own = renderHookWithProviders(() => useWorkshopResults(null, controls({ ...search, activeSource: 'subscribed' })))
    await waitFor(() => { expect(own.result.current.tagFiltered.map((i) => i.publishedFileId)).toEqual(['2']) })
    const creator = renderHookWithProviders(() => useWorkshopResults('777', controls(search)))
    await waitFor(() => { expect(creator.result.current.tagFiltered.map((i) => i.publishedFileId)).toEqual(['8']) })
  })

  it('asks once for a typed search, and not again for the lists it searches itself', async () => {
    fake.api.workshop.queryByCreator.mockResolvedValue({ items: [item('8')], totalResults: 1 })
    const start = { creator: null as string | null, text: '' }
    const { result, rerender } = renderHookWithProviders(
      ({ creator, text }: typeof start) => useWorkshopResults(creator, controls({ steamSearchText: text, searchText: text })),
      { initialProps: start }
    )
    await waitFor(() => { expect(result.current.allItems).toHaveLength(3) })
    for (const text of ['f', 'fo', 'for']) rerender({ creator: null, text })
    await waitFor(() => { expect(fake.api.workshop.query).toHaveBeenCalledTimes(2) })
    expect(fake.api.workshop.query).toHaveBeenLastCalledWith(expect.objectContaining({ searchText: 'for' }))
    rerender({ creator: '777', text: '' })
    await waitFor(() => { expect(result.current.tagFiltered).toHaveLength(1) })
    rerender({ creator: '777', text: 'nothing' })
    expect(result.current.tagFiltered).toHaveLength(0)
    await act(async () => { await new Promise((r) => setTimeout(r, 350)) })
    expect(fake.api.workshop.queryByCreator).toHaveBeenCalledTimes(1)
    rerender({ creator: null, text: 'for' })
    await act(async () => { await new Promise((r) => setTimeout(r, 350)) })
    expect(fake.api.workshop.query).toHaveBeenCalledTimes(2)
  })

  it('lists an item once that moved to the next page, and says whether more may come', async () => {
    let answer!: () => void
    fake.api.workshop.query.mockImplementation(async (p: { page: number }) => {
      if (p.page === 1) return { items: [item('1'), item('2')], totalResults: 60 }
      await new Promise<void>((r) => { answer = r })
      return { items: [item('2'), item('4')], totalResults: 60 }
    })
    const { result } = renderHookWithProviders(() => useWorkshopResults(null, controls()))
    await waitFor(() => { expect(result.current.isFetchingNextPage).toBe(true) })
    expect(result.current.mayFindMore).toBe(true)
    await act(async () => { answer() })
    await waitFor(() => { expect(result.current.allItems.map((i) => i.publishedFileId)).toEqual(['1', '2', '4']) })
    await waitFor(() => { expect(result.current.mayFindMore).toBe(false) })
  })

  it('applies the local filters', async () => {
    const { result } = renderHookWithProviders(() => useWorkshopResults(null, controls({ filters: { ...DEFAULT_STATE, notDownloaded: true } })))
    await waitFor(() => { expect(result.current.allItems).toHaveLength(3) })
    expect(result.current.tagFiltered.map((i) => i.publishedFileId)).toEqual(['2', '3'])
    expect(result.current.totalFiltered).toBe(2)
  })

  it('hides everything the library or a backup already holds, downloaded or not', async () => {
    const { result } = renderHookWithProviders(() => useWorkshopResults(null, controls({ filters: { ...DEFAULT_STATE, notInLibrary: true } })))
    await waitFor(() => { expect(result.current.allItems).toHaveLength(3) })
    expect(result.current.libraryIdSet.has('2')).toBe(true)
    expect(result.current.playableSet.has('2')).toBe(false)
    expect(result.current.tagFiltered.map((i) => i.publishedFileId)).toEqual(['3'])
  })

  it('fetches more pages while the filtered list does not fill the view', async () => {
    // a real answer takes a moment, an instant one would never show the loading state the effect waits for
    fake.api.workshop.query.mockImplementation(async (p: { page: number }) => {
      await new Promise((r) => setTimeout(r, 20))
      return { items: [item(String(p.page))], totalResults: 1000 }
    })
    const { result } = renderHookWithProviders(() => useWorkshopResults(null, controls()))
    await waitFor(() => { expect(fake.api.workshop.query.mock.calls.length).toBeGreaterThanOrEqual(3) }, { timeout: 3000 })
    expect(result.current.hasNextPage).toBeTruthy()
  })

  it('waits before it asks again for a page that failed', async () => {
    fake.api.workshop.query.mockImplementation(async (p: { page: number }) => {
      await new Promise((r) => setTimeout(r, 5))
      if (p.page > 1) throw new Error('[[we-error:throttled]] slow down')
      return { items: [item('1')], totalResults: 1000 }
    })
    renderHookWithProviders(() => useWorkshopResults(null, controls()))
    const asked = () => fake.api.workshop.query.mock.calls.filter(([p]) => (p as { page: number }).page === 2).length
    await waitFor(() => { expect(asked()).toBe(1) })
    await act(async () => { await new Promise((r) => setTimeout(r, 200)) })
    expect(asked()).toBe(1)
  })

  it('goes back to page 1 when the search changes, and keeps the page otherwise', async () => {
    fake.api.workshop.query.mockResolvedValue({ items: Array.from({ length: 5 }, (_, i) => item(String(i))), totalResults: 5 })
    const { result, rerender } = renderHookWithProviders(({ text }: { text: string }) => useWorkshopResults(null, controls({ searchText: text })), { initialProps: { text: '' } })
    await waitFor(() => { expect(result.current.allItems).toHaveLength(5) })
    act(() => { result.current.setPageSize(2) })
    act(() => { result.current.setPage(3) })
    expect(result.current.page).toBe(3)
    rerender({ text: 'x' })
    await waitFor(() => { expect(result.current.page).toBe(1) })
  })

  it('lets a page number past the end fall back to the last page', async () => {
    const { result } = renderHookWithProviders(() => useWorkshopResults(null, controls()))
    await waitFor(() => { expect(result.current.allItems).toHaveLength(3) })
    act(() => { result.current.setPage(9) })
    expect(result.current.safePage).toBe(result.current.totalPages)
  })
})
