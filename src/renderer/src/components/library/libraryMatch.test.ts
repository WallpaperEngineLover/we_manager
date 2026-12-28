import { describe, expect, it, vi } from 'vitest'
import { ALL_RESOLUTION_TAGS } from '@shared/resolutions'
import type { WallpaperMeta } from '@shared/types'
import type { SteamSets } from './libraryMatch'

vi.hoisted(() => {
  const store = new Map<string, string>()
  const g = globalThis as Record<string, unknown>
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) }
  Object.defineProperty(globalThis, 'navigator', { value: { languages: ['en'] }, configurable: true })
  g.document = { documentElement: {} }
})

const { DEFAULT_STATE } = await import('./libraryFilters')
const { filterWallpapers, folderTotals, itemsOfFolder, resolutionTotals, statusCounts } = await import('./libraryMatch')

function wp(id: string, extra: Partial<WallpaperMeta> = {}): WallpaperMeta {
  return { id, title: id, type: 'scene', source: 'workshop', tags: [], ...extra } as WallpaperMeta
}

const sets: SteamSets = { liked: new Set(['2']), disliked: new Set(['3']), favorite: new Set(['2', '3']), playing: new Set(['1']) }
const all = [wp('1'), wp('2', { hdr: true }), wp('3', { type: 'video', videoCodec: 'h264', downloadFailed: true })]

function ids(state: Partial<typeof DEFAULT_STATE>) {
  return filterWallpapers(all, { ...DEFAULT_STATE, ...state }, sets).map((w) => w.id)
}

describe('filterWallpapers', () => {
  it('keeps everything without a filter', () => {
    expect(ids({})).toEqual(['1', '2', '3'])
  })

  it('applies the yes/no filters together', () => {
    expect(ids({ favoritesOnly: true })).toEqual(['2', '3'])
    expect(ids({ favoritesOnly: true, likedOnly: true })).toEqual(['2'])
    expect(ids({ hdrOnly: true, dislikedOnly: true })).toEqual([])
    expect(ids({ failedOnly: true })).toEqual(['3'])
    expect(ids({ playingOnly: true })).toEqual(['1'])
  })

  it('takes every resolution as no filter, for wallpapers without one', () => {
    expect(ids({ resolutions: ALL_RESOLUTION_TAGS })).toEqual(['1', '2', '3'])
    expect(ids({ resolutions: ['1920 x 1080'] })).toEqual([])
  })

  it('finds a tag in any spelling', () => {
    const state = { ...DEFAULT_STATE, genres: ['Pixel art'] }
    expect(filterWallpapers([wp('1', { tags: ['Pixel Art'] })], state, sets)).toHaveLength(1)
  })

  it('filters by codec', () => {
    expect(ids({ h264Only: true })).toEqual(['3'])
    expect(ids({ h265Only: true })).toEqual([])
  })

  it('narrows by one type or several', () => {
    expect(ids({ types: ['Video'] })).toEqual(['3'])
    expect(ids({ types: ['Video', 'Web'] })).toEqual(['3'])
  })
})

describe('statusCounts', () => {
  it('counts every flag', () => {
    expect(statusCounts(all, sets)).toMatchObject({ failedOnly: 1, likedOnly: 1, dislikedOnly: 1, favoritesOnly: 2, hdrOnly: 1, h264Only: 1, h265Only: 0 })
  })
})

describe('folder views', () => {
  const folders = [
    { id: 'f1', name: 'one', items: ['1', 'gone'] },
    { id: 'f2', name: 'two', items: ['2'] }
  ]

  it('counts only items that exist and collects those in folders', () => {
    const { inFolders, counts } = folderTotals(folders as never, new Set(['1', '2', '3']))
    expect([...inFolders].sort()).toEqual(['1', '2'])
    expect(counts.get('f1')).toBe(1)
    expect(counts.get('f2')).toBe(1)
  })

  it('shows the unsorted ones without a folder and everything for a missing one', () => {
    const unsorted = [all[2]]
    expect(itemsOfFolder(all, unsorted, folders as never, null)).toBe(unsorted)
    expect(itemsOfFolder(all, unsorted, folders as never, 'nope')).toBe(all)
    expect(itemsOfFolder(all, unsorted, folders as never, 'f2').map((w) => w.id)).toEqual(['2'])
  })

  it('counts resolutions', () => {
    const counts = resolutionTotals([wp('1', { resolutions: ['1920x1080'] }), wp('2', { resolutions: ['1920x1080', '3840x2160'] })])
    expect(counts.get('1920x1080')).toBe(2)
    expect(counts.get('3840x2160')).toBe(1)
  })
})
