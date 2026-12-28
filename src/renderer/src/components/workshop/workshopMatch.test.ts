import { describe, expect, it } from 'vitest'
import type { WorkshopItem } from '@shared/types'
import { DEFAULT_STATE } from './workshopFilters'
import { filterWorkshopItems, pageOf, type ItemSets } from './workshopMatch'

function item(id: string, extra: Partial<WorkshopItem> = {}): WorkshopItem {
  return { publishedFileId: id, title: `item ${id}`, description: '', tags: [], creatorSteamId: 'a', fileSize: 100 * 1024 * 1024, ...extra } as WorkshopItem
}

const sets: ItemSets = { playable: new Set(['1']), library: new Set(['1', '2']), liked: new Set(['2']), disliked: new Set(), favorite: new Set(['3']) }
const none = { requiredTerms: [], excludeTerms: [] }
const effective = { types: [], assetTypes: [], assetGenres: [], scriptTypes: [], ageRatings: [], resolutions: [], genres: [] }
const items = [item('1'), item('2', { fileSize: 900 * 1024 * 1024 }), item('3', { fileSize: undefined })]

function ids(filters: Partial<typeof DEFAULT_STATE>, searchQuery: object = none) {
  return filterWorkshopItems(items, { filters: { ...DEFAULT_STATE, ...filters }, effective, searchQuery: searchQuery as never, sets }).map((i) => i.publishedFileId)
}

describe('filterWorkshopItems', () => {
  it('hides what is already downloaded, liked or favorited when asked', () => {
    expect(ids({ notDownloaded: true })).toEqual(['2', '3'])
    expect(ids({ notInLibrary: true })).toEqual(['3'])
    expect(ids({ notLiked: true })).toEqual(['1', '3'])
    expect(ids({ notFavorited: true })).toEqual(['1', '2'])
  })

  it('returns the input untouched when nothing filters', () => {
    expect(ids({})).toEqual(['1', '2', '3'])
    expect(filterWorkshopItems(items, { filters: DEFAULT_STATE, effective, searchQuery: none as never, sets })).toBe(items)
  })

  it('applies the size limit and drops unknown sizes', () => {
    expect(ids({ sizeFilterMode: 'lt', sizeFilterMb: 500 })).toEqual(['1'])
    expect(ids({ sizeFilterMode: 'gt', sizeFilterMb: 500 })).toEqual(['2'])
  })

  it('needs one of the plain words where Steam does not search', () => {
    const found = filterWorkshopItems(items, { filters: DEFAULT_STATE, effective, searchQuery: none as never, sets, anyTerms: ['item 1', 'item 3'] })
    expect(found.map((i) => i.publishedFileId)).toEqual(['1', '3'])
  })

  it('takes a tag in any spelling', () => {
    const tagged = [item('1', { tags: ['Other Resolution'] }), item('2', { tags: ['1920 x 1080'] })]
    const found = filterWorkshopItems(tagged, { filters: DEFAULT_STATE, effective: { ...effective, resolutions: ['Other resolution', 'Dynamic resolution'] }, searchQuery: none as never, sets })
    expect(found.map((i) => i.publishedFileId)).toEqual(['1'])
  })

  it('matches search terms against title, description and tags', () => {
    expect(ids({}, { requiredTerms: ['item 2'], excludeTerms: [] })).toEqual(['2'])
    expect(ids({}, { requiredTerms: [], excludeTerms: ['item 2'] })).toEqual(['1', '3'])
  })
})

describe('pageOf', () => {
  const list = [item('1'), item('2', { creatorSteamId: 'b' }), item('3'), item('4')]
  const ignored = new Set(['b'])

  it('cuts the page and keeps ignored items out', () => {
    expect(pageOf(list, 1, 3, ignored, false).paginatedItems.map((i) => i.publishedFileId)).toEqual(['1', '3'])
  })

  it('puts ignored items at the end of their page when shown', () => {
    expect(pageOf(list, 1, 3, ignored, true).paginatedItems.map((i) => i.publishedFileId)).toEqual(['1', '3', '2'])
    expect(pageOf(list, 2, 3, ignored, true).paginatedItems.map((i) => i.publishedFileId)).toEqual(['4'])
  })
})
