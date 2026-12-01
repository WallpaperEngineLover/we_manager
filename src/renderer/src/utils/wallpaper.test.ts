import { describe, expect, it, vi } from 'vitest'
import type { WallpaperMeta } from '@shared/types'

vi.hoisted(() => {
  const store = new Map<string, string>()
  const g = globalThis as Record<string, unknown>
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) }
  Object.defineProperty(globalThis, 'navigator', { value: { languages: ['en'] }, configurable: true })
  g.document = { documentElement: {} }
})

const w = await import('./wallpaper')

function wp(extra: Partial<WallpaperMeta> = {}): WallpaperMeta {
  return { id: '1', title: 'x', type: 'video', source: 'workshop', tags: [], ...extra } as WallpaperMeta
}

describe('wallpaper state helpers', () => {
  it('plays only finished local items', () => {
    expect(w.isPlayable({ localPath: '/a' })).toBe(true)
    expect(w.isPlayable({})).toBe(false)
    expect(w.isPlayable({ localPath: '/a', downloading: true })).toBe(false)
    expect(w.isPlayable({ localPath: '/a', downloadFailed: true })).toBe(false)
  })

  it('optimizes videos outside the workshop folder', () => {
    expect(w.isOptimizableVideo({ type: 'video', source: 'local' })).toBe(true)
    expect(w.isOptimizableVideo({ type: 'video', source: 'workshop' })).toBe(false)
    expect(w.isOptimizableVideo({ type: 'scene', source: 'local' })).toBe(false)
  })

  it('knows backups', () => {
    expect(w.hasBackup(wp({ backedUp: true }))).toBe(true)
    expect(w.hasBackup(wp({ source: 'backup' }))).toBe(true)
    expect(w.hasBackup(wp())).toBe(false)
  })

  it('calls a backup outdated only for live workshop items', () => {
    expect(w.isBackupOutdated(wp({ backedUp: true, backupOutdated: true }))).toBe(true)
    expect(w.isBackupOutdated(wp({ backedUp: true, backupOutdated: true, unavailable: true }))).toBe(false)
    expect(w.isBackupOutdated(wp({ backupOutdated: true }))).toBe(false)
  })

  it('flags damaged files unless a download explains them', () => {
    expect(w.hasDamagedFiles(wp({ verifyProblem: 'brokenProject' }))).toBe(true)
    expect(w.hasDamagedFiles(wp({ verifyProblem: 'brokenProject', downloading: true }))).toBe(false)
    expect(w.hasDamagedFiles(wp())).toBe(false)
  })

  it('filters by codec', () => {
    expect(w.isH265('hevc')).toBe(true)
    expect(w.isH265(undefined)).toBe(false)
    expect(w.matchesCodecFilter('h264', { h264Only: true, h265Only: false })).toBe(true)
    expect(w.matchesCodecFilter('hevc', { h264Only: true, h265Only: false })).toBe(false)
    expect(w.matchesCodecFilter('hevc', { h264Only: true, h265Only: true })).toBe(true)
  })

  it('builds the video path only for videos with a file', () => {
    expect(w.videoPath(wp({ localPath: '/lib/1', file: 'a.mp4' }))).toBe('/lib/1/a.mp4')
    expect(w.videoPath(wp({ localPath: '/lib/1' }))).toBeUndefined()
    expect(w.videoPath(wp({ type: 'scene', localPath: '/lib/1', file: 'a.pkg' }))).toBeUndefined()
  })
})

describe('creators', () => {
  it('can browse workshop ids and stored authors', () => {
    expect(w.canBrowseCreator(wp())).toBe(true)
    expect(w.canBrowseCreator(wp({ id: 'folder', source: 'backup', authorSteamId: '7' }))).toBe(true)
    expect(w.canBrowseCreator(wp({ id: 'folder', source: 'local', authorSteamId: '7' }))).toBe(false)
    expect(w.canBrowseCreator(wp({ id: 'folder', source: 'backup' }))).toBe(false)
  })

  it('resolves the creator from the item, then from the workshop', async () => {
    expect(await w.resolveCreatorSteamId(wp({ authorSteamId: '9' }))).toBe('9')
    expect(await w.resolveCreatorSteamId(wp({ id: 'name' }))).toBeUndefined()
    const getItem = vi.fn<(id: string) => Promise<{ creatorSteamId: string } | null>>()
    ;(globalThis as Record<string, unknown>).window = { electronAPI: { workshop: { getItem } } }
    getItem.mockResolvedValueOnce({ creatorSteamId: '42' })
    expect(await w.resolveCreatorSteamId(wp())).toBe('42')
    getItem.mockRejectedValueOnce(new Error('offline'))
    expect(await w.resolveCreatorSteamId(wp())).toBeUndefined()
  })
})

describe('summaries', () => {
  it('summarizes a backup run', () => {
    expect(w.backupSummary({ backedUp: 2, alreadyBackedUp: 0, failed: 0, unsubscribed: 0 })).toBeTruthy()
    const long = w.backupSummary({ backedUp: 2, alreadyBackedUp: 1, failed: 3, unsubscribed: 1 })
    expect(long.split(',').length).toBeGreaterThan(2)
  })

  it('picks the verb of a mixed or single kind of transfer', () => {
    const backup = w.progressVerb([{}])
    const move = w.progressVerb([{ action: 'move' }])
    const copy = w.progressVerb([{ action: 'copy' }])
    expect(w.progressVerb([{ action: 'copy' }, { action: 'move' }])).toBe(copy)
    expect(new Set([backup, move, copy]).size).toBe(3)
  })

  it('names the reason when transfers fail', () => {
    const one = w.transferSummary({ done: 1, alreadyThere: 2, failed: [{ title: 'A', reason: 'disk full' }] }, 'copy', 'Lib')
    expect(one).toContain('disk full')
    expect(one).toContain('A')
    const many = w.transferSummary({ done: 0, alreadyThere: 0, failed: [{ title: 'A', reason: 'r1' }, { title: 'B', reason: 'r2' }] }, 'move', 'Lib')
    expect(many).toContain('r1')
    expect(many).not.toContain('r2')
  })

  it('collects what the detail sidebar shows before it has loaded', () => {
    const props = w.detailSidebarProps(wp({ tags: ['a'], resolutions: ['1080p'], localPath: '/x', previewUrl: 'u', fileSize: 5, subscribed: true }))
    expect(props).toMatchObject({ fallbackTitle: 'x', fallbackTags: ['a', '1080p'], localFileSize: 5, isSubscribed: true, canPlay: true, fallbackPreviewUrl: 'u' })
  })

  it('labels verify problems', () => {
    expect(w.verifyProblemLabel('missingData')).toBeTruthy()
  })
})
