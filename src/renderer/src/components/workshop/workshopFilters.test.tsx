// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { MAX_TREND_DAYS, earliestTrendDate, isoDate, DEFAULT_STATE, ALL_TAGS, STORAGE_KEY, effectiveTags, loadFilters, loadPublishedRange, loadTrendWindow, publishedRangeSeconds, trendWindowDays } from './workshopFilters'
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

  it('keeps resolutions unticked, only an older state is widened', () => {
    const resolutions = ALL_TAGS.resolutions.filter((tag) => !/^(Ultrawide|Dual|Triple|Portrait) Standard/.test(tag))
    expect(loadFilters({ ...DEFAULT_STATE, resolutions }).resolutions).toEqual(resolutions)
    expect(loadFilters({ _v: 2, resolutions }).resolutions).toEqual(ALL_TAGS.resolutions)
    expect(loadFilters({ ...DEFAULT_STATE, resolutions: 'x' }).resolutions).toEqual([])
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

  it('drops the asset groups while no assets are asked for', () => {
    const { result } = renderHook(() => useWorkshopFilters(null, null))
    const base = result.current.activeCount
    act(() => { result.current.setFilter('assetTypes', ['Script']) })
    expect(result.current.steamTags).not.toContain('Script')
    expect(result.current.activeCount).toBe(base)
    act(() => { result.current.setFilter('types', ['Asset']) })
    expect(result.current.steamTags).toEqual(expect.arrayContaining(['Asset', 'Script']))
  })

  it('does not repeat a request when the view is opened again', () => {
    const request = { assets: 'asset' as const, serial: 1 }
    const first = renderHook(() => useWorkshopFilters(null, request))
    expect(first.result.current.filters.types).toEqual(['Asset'])
    act(() => { first.result.current.setFilter('types', ['Scene']) })
    first.unmount()
    const again = renderHook(() => useWorkshopFilters(null, request))
    expect(again.result.current.filters.types).toEqual(['Scene'])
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

describe('trend window', () => {
  const now = new Date(2026, 11, 8, 15, 30)

  it('counts a start date inclusively up to today', () => {
    expect(trendWindowDays('2026-12-08', now)).toBe(1)
    expect(trendWindowDays('2026-12-01', now)).toBe(8)
    expect(trendWindowDays('2026-03-01', now)).toBe(283)
  })

  it('keeps presets and clamps future dates to one day', () => {
    expect(trendWindowDays(30, now)).toBe(30)
    expect(trendWindowDays('2027-01-01', now)).toBe(1)
  })

  it('goes back a year at most, as Steam does', () => {
    expect(trendWindowDays('2024-01-01', now)).toBe(MAX_TREND_DAYS)
    expect(trendWindowDays(earliestTrendDate(now), now)).toBe(MAX_TREND_DAYS)
  })

  it('loads presets and dates, falls back to a week', () => {
    expect(loadTrendWindow(90)).toBe(90)
    const lately = isoDate(new Date(Date.now() - 100 * 86_400_000))
    expect(loadTrendWindow(lately)).toBe(lately)
    expect(loadTrendWindow('2020-01-15')).toBe(MAX_TREND_DAYS)
    expect(loadTrendWindow(12)).toBe(7)
    expect(loadTrendWindow('yesterday')).toBe(7)
  })
})

describe('published range', () => {
  const now = new Date(2026, 11, 8, 15, 30)
  const at = (y: number, m: number, d: number) => Math.floor(new Date(y, m, d).getTime() / 1000)

  it('turns a preset into a start counted like the trend window', () => {
    expect(publishedRangeSeconds('any', now)).toBeNull()
    expect(publishedRangeSeconds(1, now)).toEqual({ start: at(2026, 11, 8), end: at(2026, 11, 9) - 1 })
    expect(publishedRangeSeconds(30, now)).toEqual({ start: at(2026, 10, 9), end: at(2026, 11, 9) - 1 })
  })

  it('takes the end date as a whole day and closes an empty end at today', () => {
    expect(publishedRangeSeconds({ from: '2025-03-01', to: '2025-03-31' }, now)).toEqual({
      start: at(2025, 2, 1),
      end: at(2025, 3, 1) - 1
    })
    expect(publishedRangeSeconds({ from: '', to: '2025-03-31' }, now)).toEqual({ start: 0, end: at(2025, 3, 1) - 1 })
    expect(publishedRangeSeconds({ from: '2025-03-01', to: '' }, now)).toEqual({ start: at(2025, 2, 1), end: at(2026, 11, 9) - 1 })
  })

  it('loads presets and ranges, anything else is any time', () => {
    expect(loadPublishedRange(7)).toBe(7)
    expect(loadPublishedRange({ from: '2025-03-01', to: '' })).toEqual({ from: '2025-03-01', to: '' })
    expect(loadPublishedRange({ from: '', to: '' })).toBe('any')
    expect(loadPublishedRange({ from: 'march', to: '' })).toBe('any')
    expect(loadPublishedRange({ from: '0002-05-01', to: '' })).toBe('any')
    expect(loadPublishedRange(12)).toBe('any')
  })
})
