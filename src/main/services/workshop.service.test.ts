import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const workshopCall = vi.fn<(method: string, ...args: unknown[]) => Promise<unknown>>()

const sizeFile = vi.hoisted(() => ({ data: { sizes: [] } as Record<string, unknown>, unreadable: false }))

const quitHandlers = vi.hoisted(() => [] as (() => void)[])

vi.mock('electron', () => ({ app: { on: (_event: string, handler: () => void) => { quitHandlers.push(handler) } } }))
vi.mock('../utils/safeStore', () => ({
  openCacheStore: () => {
    const target: Record<string, unknown> = sizeFile.unreadable ? { sizes: [] } : sizeFile.data
    return {
      get: (key: string) => target[key],
      set: (key: string, value: unknown) => {
        target[key] = value
      }
    }
  }
}))
vi.mock('./steam.service', () => ({
  workshopCall: (method: string, ...args: unknown[]) => workshopCall(method, ...args),
  getSubscribedItems: async () => [],
  getLocalAccountId: async () => 4242
}))

let { isWallpaperEngineItem, queryWorkshop } = await import('./workshop.service')

async function restart(): Promise<void> {
  vi.resetModules()
  ;({ isWallpaperEngineItem, queryWorkshop } = await import('./workshop.service'))
}

describe('isWallpaperEngineItem', () => {
  beforeEach(() => workshopCall.mockReset())

  it('accepts an item made for Wallpaper Engine', async () => {
    workshopCall.mockResolvedValue({ items: [{ publishedFileId: 5n, consumerAppId: 431960 }] })
    expect(await isWallpaperEngineItem('5')).toBe(true)
    expect(workshopCall).toHaveBeenCalledWith('getItems', [5n])
  })

  it('refuses an item of another app and one Steam does not know', async () => {
    workshopCall.mockResolvedValue({ items: [{ publishedFileId: 5n, consumerAppId: 730 }] })
    expect(await isWallpaperEngineItem('5')).toBe(false)
    workshopCall.mockResolvedValue({ items: [null] })
    expect(await isWallpaperEngineItem('5')).toBe(false)
  })

  it('does not guess when Steam reports no app', async () => {
    workshopCall.mockResolvedValue({ items: [{ publishedFileId: 5n }] })
    expect(await isWallpaperEngineItem('5')).toBe(true)
  })
})

function page(updated = 100) {
  return {
    items: [{ publishedFileId: 5n, title: 't', description: '', owner: { steamId64: 1n }, tags: [], timeCreated: 1, timeUpdated: updated, numUpvotes: 0, numDownvotes: 0 }],
    totalResults: 1
  }
}

describe('an item Steam does not return', () => {
  beforeEach(() => workshopCall.mockReset())

  it('is gone only when Steam answers without it, an outage throws', async () => {
    const { findSteamItem, getWorkshopItem } = await import('./workshop.service')
    workshopCall.mockImplementation(async (method) => {
      if (method === 'getItem') throw new Error('requested service is unavailable')
      return { items: [null] }
    })
    await expect(getWorkshopItem('5')).resolves.toBeNull()

    workshopCall.mockRejectedValue(new Error('requested service is unavailable'))
    await expect(getWorkshopItem('5')).rejects.toThrow('unavailable')
    await expect(findSteamItem('5')).rejects.toThrow('unavailable')

    workshopCall.mockImplementation(async (method) => {
      if (method === 'getItem') throw new Error('operation timed out')
      return { items: [{ publishedFileId: 5n, owner: { steamId64: 1n } }] }
    })
    await expect(findSteamItem('5')).rejects.toThrow('timed out')
  })
})

describe('queryWorkshop source', () => {
  beforeEach(() => workshopCall.mockReset())

  it.each([
    ['friendsFavorites', 4],
    ['friendsCreated', 5],
    ['followed', 7]
  ] as const)('%s uses Steam query type %i whatever the sort says', async (source, type) => {
    workshopCall.mockResolvedValue({ items: [], totalResults: 0 })
    await queryWorkshop({ source, queryType: 'RankedByVote' })
    expect(workshopCall.mock.calls[0][2]).toBe(type)
  })

  it('lists the local user\'s subscriptions with the chosen sort', async () => {
    workshopCall.mockResolvedValue({ items: [], totalResults: 0 })
    await queryWorkshop({ source: 'subscribed', queryType: 'RankedByVote' })
    const [method, , account, listType, , order] = workshopCall.mock.calls[0]
    expect([method, account, listType, order]).toEqual(['getUserItems', 4242, 5, 5])
  })

  it('keeps the chosen sort for everything', async () => {
    workshopCall.mockResolvedValue({ items: [], totalResults: 0 })
    await queryWorkshop({ source: 'all', queryType: 'RankedByVote' })
    expect(workshopCall.mock.calls[0][2]).toBe(0)
  })
  it('passes the trend window only to the trend sort', async () => {
    workshopCall.mockResolvedValue({ items: [], totalResults: 0 })
    await queryWorkshop({ source: 'all', queryType: 'RankedByTrend', trendDays: 30 })
    await queryWorkshop({ source: 'all', queryType: 'RankedByVote', trendDays: 30 })
    expect(workshopCall.mock.calls[0][2]).toBe(3)
    const days = workshopCall.mock.calls.map((call) => (call[6] as { rankedByTrendDays?: number }).rankedByTrendDays)
    expect(days).toEqual([30, undefined])
  })

  it('passes the published range on any sort', async () => {
    workshopCall.mockResolvedValue({ items: [], totalResults: 0 })
    await queryWorkshop({ source: 'all', queryType: 'RankedByVote', createdStart: 100, createdEnd: 200 })
    const config = workshopCall.mock.calls[0][6] as { timeCreatedStart?: number; timeCreatedEnd?: number }
    expect([config.timeCreatedStart, config.timeCreatedEnd]).toEqual([100, 200])
  })
})

function answer(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (name: string) => headers[name] ?? null },
    json: async () => {
      if (typeof body === 'string') throw new SyntaxError('not json')
      return body
    }
  }
}

const sizeBody = { response: { publishedfiledetails: [{ publishedfileid: '5', file_size: '1234' }] } }

describe('file sizes', () => {
  const fetchMock = vi.fn<(url: string, init?: unknown) => Promise<unknown>>()

  beforeEach(async () => {
    workshopCall.mockReset()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    vi.useFakeTimers({ toFake: ['Date'] })
    sizeFile.data = { sizes: [] }
    sizeFile.unreadable = false
    await restart()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('asks for a size once and serves the next listing from the cache', async () => {
    workshopCall.mockResolvedValue(page())
    fetchMock.mockResolvedValue(answer(sizeBody))
    expect((await queryWorkshop({})).items[0].fileSize).toBe(1234)
    expect((await queryWorkshop({})).items[0].fileSize).toBe(1234)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('still lists the items when the size cache file cannot be opened', async () => {
    sizeFile.unreadable = true
    await restart()
    workshopCall.mockResolvedValue(page())
    fetchMock.mockResolvedValue(answer(sizeBody))
    expect((await queryWorkshop({})).items[0].fileSize).toBe(1234)
    expect((await queryWorkshop({})).items[0].fileSize).toBe(1234)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('reads a size saved by an earlier run', async () => {
    sizeFile.data = { sizes: [['5', { size: 99, updated: 100 }]] }
    await restart()
    workshopCall.mockResolvedValue(page(100))
    expect((await queryWorkshop({})).items[0].fileSize).toBe(99)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('saves the sizes in the order they were learned', async () => {
    quitHandlers.length = 0
    await restart()
    const items = [30n, 20n, 10n].map((id) => ({ ...page().items[0], publishedFileId: id }))
    workshopCall.mockResolvedValue({ items, totalResults: 3 })
    fetchMock.mockResolvedValue(answer({
      response: { publishedfiledetails: [30, 20, 10].map((id) => ({ publishedfileid: String(id), file_size: String(id) })) }
    }))
    await queryWorkshop({})
    for (const handler of quitHandlers) handler()
    expect((sizeFile.data.sizes as [string, unknown][]).map(([id]) => id)).toEqual(['30', '20', '10'])
  })

  it('asks again once the item was updated', async () => {
    workshopCall.mockResolvedValue(page(100))
    fetchMock.mockResolvedValue(answer(sizeBody))
    await queryWorkshop({})
    workshopCall.mockResolvedValue(page(200))
    fetchMock.mockResolvedValue(answer({ response: { publishedfiledetails: [{ publishedfileid: '5', file_size: '4321' }] } }))
    expect((await queryWorkshop({})).items[0].fileSize).toBe(4321)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('pauses after a 429 and goes on when the pause is over', async () => {
    workshopCall.mockResolvedValue(page())
    fetchMock.mockResolvedValue(answer('slow down', 429, { 'retry-after': '120' }))
    expect((await queryWorkshop({})).items[0].fileSize).toBeUndefined()
    expect((await queryWorkshop({})).items[0].fileSize).toBeUndefined()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    vi.setSystemTime(Date.now() + 121_000)
    fetchMock.mockResolvedValue(answer(sizeBody))
    expect((await queryWorkshop({})).items[0].fileSize).toBe(1234)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('does not repeat a failed request for every listing', async () => {
    workshopCall.mockResolvedValue(page())
    fetchMock.mockResolvedValue(answer('oops', 503))
    await queryWorkshop({})
    await queryWorkshop({})
    expect(fetchMock).toHaveBeenCalledTimes(1)

    vi.setSystemTime(Date.now() + 61_000)
    fetchMock.mockResolvedValue(answer(sizeBody))
    expect((await queryWorkshop({})).items[0].fileSize).toBe(1234)
  })
})
