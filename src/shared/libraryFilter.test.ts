import { describe, expect, it } from 'vitest'
import { matchingWallpapers } from './libraryFilter'
import type { WallpaperMeta } from './types'

const all = [
  { id: 'MyFolder', title: 'Cool Anime' },
  { id: '123456', title: 'Rain', description: 'an anime street' },
  { id: '7', title: 'Sea' }
] as WallpaperMeta[]
const found = (searchText?: string): string[] => matchingWallpapers(all, { searchText }).map((w) => w.id)

describe('matchingWallpapers', () => {
  it('searches titles, descriptions and whole ids, spaces around the text do not count', () => {
    expect(found(' anime ')).toEqual(['MyFolder', '123456'])
    expect(found(' 123456 ')).toEqual(['123456'])
    expect(found('12345')).toEqual([])
    expect(found('MyFolder')).toEqual(['MyFolder'])
  })

  it('shows everything without a text', () => {
    expect(found()).toHaveLength(3)
    expect(found('  ')).toHaveLength(3)
  })
})
