import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../utils/safeStore', () => ({
  openStore: (o: { defaults: Record<string, unknown> }) => {
    const data = structuredClone(o.defaults)
    return { get: (k: string) => data[k], set: (k: string, v: unknown) => { data[k] = v } }
  }
}))

const pl = await import('./playlist.service')

let id: string
beforeEach(() => {
  for (const p of pl.getAllPlaylists().slice()) pl.deletePlaylist(p.id)
  id = pl.createPlaylist('Mix').id
})

describe('playlists', () => {
  it('creates a playlist with default settings', () => {
    const p = pl.getPlaylist(id)!
    expect(p.title).toBe('Mix')
    expect(p.items).toEqual([])
    expect(p.settings.defaultDurationSec).toBe(600)
    expect(pl.getPlaylist('missing')).toBeNull()
  })

  it('keeps a list a caller already holds when a later write changes the playlists', () => {
    const held = pl.getAllPlaylists()
    pl.renamePlaylist(id, 'Other')
    expect(held[0].title).toBe('Mix')
    expect(pl.getAllPlaylists()[0].title).toBe('Other')
  })

  it('renames and deletes', () => {
    expect(pl.renamePlaylist(id, 'New')!.title).toBe('New')
    expect(pl.renamePlaylist('missing', 'x')).toBeNull()
    pl.deletePlaylist(id)
    expect(pl.getAllPlaylists()).toEqual([])
  })

  it('merges setting changes', () => {
    const p = pl.updatePlaylistSettings(id, { randomize: true })!
    expect(p.settings).toMatchObject({ randomize: true, sortBy: 'manual' })
  })

  it('adds each wallpaper once', () => {
    pl.addItemsToPlaylist(id, ['1', '2', '1'])
    pl.addItemsToPlaylist(id, ['2', '3'])
    expect(pl.getPlaylist(id)!.items.map((i) => i.wallpaperId)).toEqual(['1', '2', '3'])
  })

  it('removes wallpapers', () => {
    pl.addItemsToPlaylist(id, ['1', '2', '3'])
    pl.removeItemsFromPlaylist(id, ['2'])
    expect(pl.getPlaylist(id)!.items.map((i) => i.wallpaperId)).toEqual(['1', '3'])
  })

  it('reorders and keeps the ones not named at the end', () => {
    pl.addItemsToPlaylist(id, ['1', '2', '3', '4'])
    pl.reorderPlaylistItems(id, ['3', 'nope', '1'])
    expect(pl.getPlaylist(id)!.items.map((i) => i.wallpaperId)).toEqual(['3', '1', '2', '4'])
  })

  it('updates only the fields of an item that were sent', () => {
    pl.addItemsToPlaylist(id, ['1'])
    pl.updatePlaylistItem(id, '1', { volume: 50 })
    pl.updatePlaylistItem(id, '1', { durationSec: 30, endMinute: 600 })
    expect(pl.getPlaylist(id)!.items[0]).toEqual({ wallpaperId: '1', volume: 50, durationSec: 30, endMinute: 600 })
    pl.updatePlaylistItem(id, '1', { volume: undefined })
    expect(pl.getPlaylist(id)!.items[0].volume).toBeUndefined()
  })

  it('leaves the playlist alone when the item is unknown', () => {
    const before = pl.getPlaylist(id)!.updatedAt
    expect(pl.updatePlaylistItem(id, 'ghost', { volume: 1 })).toBeNull()
    expect(pl.getPlaylist(id)!.updatedAt).toBe(before)
  })

  it('removes items whose wallpaper is gone', () => {
    pl.addItemsToPlaylist(id, ['1', '2', '3'])
    expect(pl.cleanupPlaylists(new Set(['1', '3']))).toBe(1)
    expect(pl.cleanupPlaylists(new Set(['1', '3']))).toBe(0)
    expect(pl.getPlaylist(id)!.items.map((i) => i.wallpaperId)).toEqual(['1', '3'])
  })
})
