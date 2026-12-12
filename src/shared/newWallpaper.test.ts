import { describe, expect, it } from 'vitest'
import { folderNameFor, kindOfFile, newProjectJson, schemeColorValue, titleFromFileName } from './newWallpaper'

describe('kindOfFile', () => {
  it('tells videos and pictures by their extension', () => {
    expect(kindOfFile('/a/Clip.MP4')).toBe('video')
    expect(kindOfFile('/a/b.webm')).toBe('video')
    expect(kindOfFile('/a/photo.JPEG')).toBe('image')
    expect(kindOfFile('/a/anim.gif')).toBeNull()
    expect(kindOfFile('/a/project.json')).toBeNull()
    expect(kindOfFile('/some.png/folder')).toBeNull()
  })
})

describe('names', () => {
  it('makes a title from the file name', () => {
    expect(titleFromFileName('My_cool__clip.v2.mp4')).toBe('My cool clip.v2')
  })

  it('makes folder names that are never a bare number', () => {
    expect(folderNameFor('Ünder the Sea!', 36)).toBe('under-the-sea-10')
    expect(folderNameFor('12345', 36)).toBe('12345-10')
    expect(folderNameFor('../..', 36)).toBe('wallpaper-10')
    expect(folderNameFor('夜の街', 36)).toBe('夜の街-10')
    expect(folderNameFor('がくえん 바다', 36)).toBe('がくえん-바다-10')
    expect(folderNameFor(`${'a'.repeat(39)}𠮷𠮷`, 36)).toBe(`${'a'.repeat(39)}𠮷-10`)
  })
})

describe('project.json', () => {
  it('spells the scheme color as fractions', () => {
    expect(schemeColorValue('#ff0080')).toBe('1 0 0.50196')
    expect(schemeColorValue('nonsense')).toBe('0 0 0')
  })

  it('holds what the form was filled with', () => {
    const project = newProjectJson({ type: 'video', file: 'a.mp4', preview: 'preview.jpg', title: 'A', description: 'd', rating: 'Mature', genres: ['Anime'], schemeColor: '#ffffff' })
    expect(project).toMatchObject({ type: 'video', file: 'a.mp4', preview: 'preview.jpg', title: 'A', description: 'd', contentrating: 'Mature', tags: ['Anime'] })
    expect(project.general).toMatchObject({ properties: { schemecolor: { type: 'color', value: '1 1 1' } } })
  })
})
