import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WorkshopItem } from '@shared/types'
import { deleteUpload, listUploads, type UploadsDeps } from './workshop-uploads'

const item = (id: string): WorkshopItem => ({
  publishedFileId: id,
  title: `Item ${id}`,
  description: '',
  previewUrl: '',
  creatorSteamId: '1',
  tags: [],
  timeUpdated: 0,
  subscriptions: 0,
  upvotes: 0,
  downvotes: 0,
  isSubscribed: false
})

function fake(ids: string[], pageSize = 2) {
  const deleted: bigint[] = []
  const gone = new Set<string>()
  const deps: UploadsDeps = {
    accountId: () => Promise.resolve(42),
    published: (account, page) => {
      expect(account).toBe(42)
      const live = ids.filter((id) => !gone.has(id))
      return Promise.resolve({ items: live.slice((page - 1) * pageSize, page * pageSize).map(item), totalResults: live.length })
    },
    deleteRaw: (id) => {
      deleted.push(id)
      gone.add(String(id))
      return Promise.resolve()
    },
    exists: (id) => Promise.resolve(!gone.has(id)),
    sleep: () => Promise.resolve()
  }
  return { deps, deleted, gone }
}

describe('workshop uploads', () => {
  afterEach(() => { vi.useRealTimers() })

  it('lists every page of the own items', async () => {
    const { deps } = fake(['1', '2', '3', '4', '5'])
    expect((await listUploads(deps)).map((i) => i.publishedFileId)).toEqual(['1', '2', '3', '4', '5'])
  })

  it('stops at an empty page', async () => {
    const { deps } = fake([])
    expect(await listUploads(deps)).toEqual([])
  })

  it('deletes an own item and sees it go', async () => {
    const { deps, deleted } = fake(['10', '11'])
    expect(await deleteUpload('11', deps)).toEqual({ ok: true })
    expect(deleted).toEqual([11n])
  })

  it('never deletes what is not on the own list or not an id', async () => {
    const { deps, deleted } = fake(['10'])
    expect((await deleteUpload('99', deps)).ok).toBe(false)
    expect((await deleteUpload('10; rm', deps)).ok).toBe(false)
    expect((await deleteUpload('', deps)).ok).toBe(false)
    expect(deleted).toEqual([])
  })

  it('reports a failing call and a deletion Steam still shows', async () => {
    const { deps } = fake(['10'])
    const failing: UploadsDeps = { ...deps, deleteRaw: () => Promise.reject(new Error('DeleteItem failed')) }
    expect(await deleteUpload('10', failing)).toEqual({ ok: false, error: 'DeleteItem failed' })

    const slow: UploadsDeps = { ...deps, deleteRaw: () => Promise.resolve(), exists: () => Promise.resolve(true) }
    expect(await deleteUpload('10', slow, 3000)).toEqual({ ok: true, stillListed: true })
  })

  it('does not look again and again when Steam takes a minute to fail', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { deps } = fake(['10'])
    let looks = 0
    const hanging: UploadsDeps = {
      ...deps,
      deleteRaw: () => {
        looks = 0
        return Promise.resolve()
      },
      exists: () => {
        looks++
        vi.setSystemTime(Date.now() + 60_000)
        return Promise.reject(new Error('timed out'))
      }
    }
    expect(await deleteUpload('10', hanging)).toEqual({ ok: true, stillListed: true })
    expect(looks).toBe(1)
  })
})
