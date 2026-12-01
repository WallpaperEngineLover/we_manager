import { describe, expect, it, vi } from 'vitest'
import type { WallpaperMeta } from '@shared/types'

vi.hoisted(() => {
  const store = new Map<string, string>()
  const g = globalThis as Record<string, unknown>
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) }
  Object.defineProperty(globalThis, 'navigator', { value: { languages: ['en'] }, configurable: true })
  g.document = { documentElement: {} }
})

const { menuTargets } = await import('./wallpaperMenuTargets')

function wp(id: string, extra: Partial<WallpaperMeta> = {}): WallpaperMeta {
  return { id, title: id, type: 'scene', source: 'workshop', tags: [], localPath: `/lib/${id}`, ...extra } as WallpaperMeta
}

describe('menuTargets', () => {
  it('offers single-item entries only for one wallpaper', () => {
    const one = menuTargets([wp('1', { source: 'local' })], false)
    expect(one.publishable?.id).toBe('1')
    expect(one.spannable?.id).toBe('1')
    const two = menuTargets([wp('1', { source: 'local' }), wp('2', { source: 'local' })], false)
    expect(two.publishable).toBeUndefined()
    expect(two.spannable).toBeUndefined()
    expect(two.splittable).toHaveLength(2)
  })

  it('locks moving only when a workshop item would be moved', () => {
    expect(menuTargets([wp('1')], true).moveLocked).toBe(true)
    expect(menuTargets([wp('1', { source: 'local' })], true).moveLocked).toBe(false)
    expect(menuTargets([wp('1')], false).moveLocked).toBe(false)
  })

  it('only backs up workshop items', () => {
    const t = menuTargets([wp('1'), wp('2', { source: 'local' })], false)
    expect(t.backupable.map((w) => w.id)).toEqual(['1'])
  })
})
