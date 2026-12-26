import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WallpaperMeta } from '@shared/types'

const wallpapers = new Map<string, WallpaperMeta>()
const applied = vi.fn<(changes: unknown) => void>()

vi.mock('electron', () => ({ app: { getPath: () => os.tmpdir() } }))
vi.mock('../i18n', () => ({ t: (key: string) => key }))
vi.mock('./config.service', () => ({ getConfiguredBackupPath: () => null }))
vi.mock('./display.service', () => ({ getWallpapersInUse: () => new Set() }))
vi.mock('./steam.service', () => ({ unsubscribeFromItem: async () => {} }))
vi.mock('./library.service', () => ({
  getWallpaper: (id: string) => wallpapers.get(id) ?? null,
  applyWallpaperChanges: (changes: unknown) => { applied(changes) },
  normalizeRating: (rating: string) => rating.toLowerCase()
}))

const { editOwnTags } = await import('./own-tags.service')

let dir = ''
const projectOf = (id: string) => path.join(dir, id, 'project.json')

function add(id: string, text: string) {
  fs.mkdirSync(path.join(dir, id))
  fs.writeFileSync(projectOf(id), text)
  wallpapers.set(id, { id, title: id, source: 'local', localPath: path.join(dir, id), tags: [] } as unknown as WallpaperMeta)
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wem-tags-'))
  wallpapers.clear()
  applied.mockReset()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('editing own wallpapers', () => {
  it('writes project.json and the library, and leaves Workshop copies and unreadable files alone', async () => {
    add('sea', '{"title":"Sea","file":"sea.mp4","tags":["CGI"]}')
    add('123456', '{"title":"Not mine","tags":[]}')
    add('broken', '{"title": oops}')
    const result = await editOwnTags(['sea', '123456', 'broken'], { add: ['Anime', 'Mature'], remove: ['CGI'], rating: 'questionable' })

    expect(result.changed).toBe(1)
    expect(result.failed.map(({ id, reason }) => [id, reason])).toEqual([['123456', 'ownTags.errNotOwn'], ['broken', 'ownTags.errProject']])
    expect(JSON.parse(fs.readFileSync(projectOf('sea'), 'utf8'))).toEqual({ title: 'Sea', file: 'sea.mp4', tags: ['Anime'], contentrating: 'Questionable' })
    expect(fs.readFileSync(projectOf('123456'), 'utf8')).toBe('{"title":"Not mine","tags":[]}')
    expect(fs.readFileSync(projectOf('broken'), 'utf8')).toBe('{"title": oops}')
    expect(applied).toHaveBeenCalledOnce()
    expect(applied).toHaveBeenCalledWith({ patches: [{ id: 'sea', patch: { tags: ['Anime'], contentRating: 'questionable' } }] })
  })
})
