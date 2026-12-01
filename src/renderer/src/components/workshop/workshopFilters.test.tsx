// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_STATE, ALL_TAGS, STORAGE_KEY, effectiveTags, loadFilters } from './workshopFilters'
import { useWorkshopFilters } from './useWorkshopFilters'

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

describe('loadFilters', () => {
  it('drops a stored state of an unknown version', () => {
    expect(loadFilters({ _v: 99, types: ['Asset'] })).toBe(DEFAULT_STATE)
    expect(loadFilters({})).toBe(DEFAULT_STATE)
  })

  it('keeps what was stored for the current version, filling in what is missing', () => {
    const state = loadFilters({ _v: DEFAULT_STATE._v, types: ['Video'], notLiked: true })
    expect(state).toMatchObject({ types: ['Video'], notLiked: true, genres: DEFAULT_STATE.genres })
  })

  it('upgrades the previous version', () => {
    const state = loadFilters({ _v: 2, showOnly: [], assetTypes: [], resolutions: ['1080p'] })
    expect(state._v).toBe(DEFAULT_STATE._v)
    expect(Array.isArray(state.resolutions)).toBe(true)
  })
})

describe('effectiveTags', () => {
  it('treats every option selected as no filter', () => {
    const effective = effectiveTags({ ...DEFAULT_STATE, types: ALL_TAGS.types, genres: ['Anime'] })
    expect(effective.types).toEqual([])
    expect(effective.genres).toEqual(['Anime'])
  })
})

describe('useWorkshopFilters', () => {
  it('starts with the default filters and counts nothing as active', () => {
    const { result } = renderHook(() => useWorkshopFilters(null, null))
    expect(result.current.filters).toEqual(DEFAULT_STATE)
    expect(result.current.statusFilterCount).toBe(0)
    expect(result.current.queryType).toBe('RankedByPublicationDate')
    expect(result.current.activeSource).toBe('all')
  })

  it('sets one filter and counts the active ones', () => {
    const { result } = renderHook(() => useWorkshopFilters(null, null))
    const base = result.current.activeCount
    act(() => { result.current.setFilter('notLiked', true); result.current.setFilter('sizeFilterMode', 'lt'); result.current.setFilter('showOnly', ['Audio Responsive']) })
    expect(result.current.statusFilterCount).toBe(1)
    expect(result.current.activeCount).toBe(base + 3)
    expect(result.current.steamTags).toContain('Audio Responsive')
  })

  it('sends a single choice of a category to Steam, several only in AND mode', () => {
    const { result } = renderHook(() => useWorkshopFilters(null, null))
    act(() => { result.current.setFilter('ageRatings', ['Everyone']) })
    expect(result.current.steamTags).toContain('Everyone')
    act(() => { result.current.setFilter('ageRatings', ['Everyone', 'Mature']) })
    expect(result.current.steamTags).not.toContain('Everyone')
    act(() => { result.current.setFilter('filterMode', 'and') })
    expect(result.current.steamTags).toEqual(expect.arrayContaining(['Everyone', 'Mature']))
  })

  it('clears everything but the AND/OR mode', () => {
    const { result } = renderHook(() => useWorkshopFilters(null, null))
    act(() => { result.current.setFilter('filterMode', 'and'); result.current.setFilter('notLiked', true) })
    act(() => { result.current.clearAll() })
    expect(result.current.filters).toEqual({ ...DEFAULT_STATE, filterMode: 'and' })
  })

  it('keeps the filters across a restart', () => {
    const first = renderHook(() => useWorkshopFilters(null, null))
    act(() => { first.result.current.setFilter('notFavorited', true) })
    first.unmount()
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).notFavorited).toBe(true)
    const second = renderHook(() => useWorkshopFilters(null, null))
    expect(second.result.current.filters.notFavorited).toBe(true)
  })

  it('ignores a stored sort or source it does not know', () => {
    localStorage.setItem('we-workshop-sort', JSON.stringify('Nonsense'))
    localStorage.setItem('we-workshop-source', JSON.stringify(5))
    const { result } = renderHook(() => useWorkshopFilters(null, null))
    expect(result.current.queryType).toBe('RankedByPublicationDate')
    expect(result.current.source).toBe('all')
  })

  it('shows everybody\'s items on a creator page whatever the source is', () => {
    localStorage.setItem('we-workshop-source', JSON.stringify('subscribed'))
    const own = renderHook(() => useWorkshopFilters(null, null))
    expect(own.result.current.activeSource).toBe('subscribed')
    const creator = renderHook(() => useWorkshopFilters('765', null))
    expect(creator.result.current.activeSource).toBe('all')
  })

  it('parses the search text into the part Steam gets and the part checked here', () => {
    const { result } = renderHook(() => useWorkshopFilters(null, null))
    act(() => { result.current.setSearchText('forest -night') })
    expect(result.current.searchQuery.excludeTerms.length + result.current.searchQuery.requiredTerms.length).toBeGreaterThan(0)
    expect(typeof result.current.steamSearchText).toBe('string')
  })

  it('turns to assets once per request from the editor', () => {
    const { result, rerender } = renderHook(({ request }) => useWorkshopFilters(null, request), { initialProps: { request: null as { assets: 'asset' | 'script'; serial: number } | null } })
    act(() => { result.current.setFilter('notLiked', true) })
    rerender({ request: { assets: 'script', serial: 1 } })
    expect(result.current.filters).toMatchObject({ types: ['Asset'], assetTypes: ['Script'], showOnly: [], notLiked: true })
    expect(result.current.assetSelected).toBe(true)
    act(() => { result.current.setFilter('types', ['Scene']) })
    rerender({ request: { assets: 'script', serial: 1 } })
    expect(result.current.filters.types).toEqual(['Scene'])
    rerender({ request: { assets: 'asset', serial: 2 } })
    expect(result.current.filters).toMatchObject({ types: ['Asset'], assetTypes: [] })
  })
})
