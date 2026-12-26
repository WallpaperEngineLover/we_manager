import { describe, expect, it } from 'vitest'
import { isOwnWallpaper, patchProjectTags } from './ownWallpaper'

describe('own wallpapers', () => {
  it('are local folders that are not a moved or copied Workshop item', () => {
    expect(isOwnWallpaper({ source: 'local', localPath: '/lib/sea-m1x' })).toBe(true)
    expect(isOwnWallpaper({ source: 'local', localPath: '/lib/3521337568' })).toBe(false)
    expect(isOwnWallpaper({ source: 'local', localPath: '/lib/3521337568/' })).toBe(false)
    expect(isOwnWallpaper({ source: 'workshop', localPath: '/ws/sea' })).toBe(false)
    expect(isOwnWallpaper({ source: 'local' })).toBe(false)
  })
})

describe('changing project.json', () => {
  it('adds and removes tags without doubling them and keeps the rest', () => {
    const project = { title: 'Sea', tags: ['anime', 'CGI', 'mine'], contentrating: 'Everyone' }
    expect(patchProjectTags(project, { add: ['Anime', 'Nature'], remove: ['CGI'] })).toEqual({
      title: 'Sea', tags: ['mine', 'Anime', 'Nature'], contentrating: 'Everyone'
    })
  })

  it('takes a rating out of the tags when it sets one', () => {
    expect(patchProjectTags({ tags: ['Mature', 'CGI'] }, { add: [], remove: [], rating: 'Everyone' })).toEqual({ tags: ['CGI'], contentrating: 'Everyone' })
    expect(patchProjectTags({}, { add: ['CGI'], remove: [] })).toEqual({ tags: ['CGI'] })
  })
})
