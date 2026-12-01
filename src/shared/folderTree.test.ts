import { describe, expect, it } from 'vitest'
import { childFolders, folderChain, folderPathLabels } from './folderTree'

const folders = [
  { id: 'a', title: 'Anime' },
  { id: 'b', title: 'Dark', parentId: 'a' },
  { id: 'c', title: 'Night', parentId: 'b' },
  { id: 'd', title: 'Games', parentId: undefined }
]

describe('folderTree', () => {
  it('lists the children of one level', () => {
    expect(childFolders(folders, null).map((f) => f.id)).toEqual(['a', 'd'])
    expect(childFolders(folders, 'a').map((f) => f.id)).toEqual(['b'])
    expect(childFolders(folders, 'c')).toEqual([])
  })

  it('builds the chain from the top', () => {
    expect(folderChain(folders, 'c')).toEqual(['a', 'b', 'c'])
    expect(folderChain(folders, 'a')).toEqual(['a'])
    expect(folderChain(folders, 'nope')).toEqual([])
  })

  it('stops at a parent loop', () => {
    const looped = [
      { id: 'x', title: 'X', parentId: 'y' },
      { id: 'y', title: 'Y', parentId: 'x' }
    ]
    expect(folderChain(looped, 'x')).toEqual(['y', 'x'])
  })

  it('joins titles into a path', () => {
    const labels = folderPathLabels(folders)
    expect(labels.get('c')).toBe('Anime / Dark / Night')
    expect(labels.get('d')).toBe('Games')
  })
})
