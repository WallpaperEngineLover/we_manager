import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('timers/promises', () => ({ setTimeout: () => Promise.resolve() }))

const caches = vi.hoisted(() => {
  const all = new Map<string, FakeCache>()
  class FakeCache {
    ids = new Set<string>()
    recorded: [string, boolean][] = []
    changeCb: ((ids: string[]) => void) | null = null
    verifiedCb: ((id: string, add: boolean, confirmed: boolean) => void) | null = null
    syncs = 0
    constructor(
      public name: string,
      _file: string,
      public source: { crawl: (accountId: number, onPage: (ids: string[]) => void) => Promise<Set<string>> }
    ) {
      all.set(name, this)
    }
    has(id: string) { return this.ids.has(id) }
    list() { return [...this.ids] }
    record(id: string, add: boolean) { this.recorded.push([id, add]); if (add) this.ids.add(id); else this.ids.delete(id) }
    applyCheck(id: string, present: boolean) { if (present) this.ids.add(id); else this.ids.delete(id); return present }
    unverified() { return ['pending'] }
    onChange(cb: (ids: string[]) => void) { this.changeCb = cb }
    onVerified(cb: (id: string, add: boolean, confirmed: boolean) => void) { this.verifiedCb = cb }
    maybeSync() { this.syncs++ }
  }
  return { all, FakeCache }
})

vi.mock('./steam-list-cache', () => ({ SteamListCache: caches.FakeCache }))

const steam = vi.hoisted(() => ({
  steamCall: vi.fn<(method: string, ...args: unknown[]) => Promise<unknown>>(),
  workshopCall: vi.fn<(method: string, ...args: unknown[]) => Promise<unknown>>(),
  isSteamRunning: vi.fn<() => boolean>(() => true),
  isSteamOnline: vi.fn<() => Promise<boolean>>(() => Promise.resolve(true)),
  getLocalAccountId: vi.fn<() => Promise<number>>(() => Promise.resolve(7)),
  withTimeout: <T>(p: Promise<T>) => p
}))
vi.mock('./steam.service', () => steam)

const votes = await import('./steam-votes')

const liked = () => caches.all.get('Liked list')!
const disliked = () => caches.all.get('Disliked list')!
const favorites = () => caches.all.get('Favorites')!

beforeEach(() => {
  vi.clearAllMocks()
  steam.isSteamRunning.mockReturnValue(true)
  steam.isSteamOnline.mockResolvedValue(true)
  steam.steamCall.mockImplementation((method) => Promise.resolve(method === 'hasMethod' ? true : undefined))
  for (const c of caches.all.values()) {
    c.ids.clear()
    c.recorded = []
    c.syncs = 0
  }
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

describe('voteOnItemAndConfirm', () => {
  it('votes through the patched api and records the vote in both lists', async () => {
    await expect(votes.voteOnItemAndConfirm(5n, true)).resolves.toBe(true)
    expect(steam.steamCall).toHaveBeenCalledWith('workshop.voteItem', 5n, true)
    expect(liked().recorded).toEqual([['5', true]])
    expect(disliked().recorded).toEqual([['5', false]])
  })

  it('refuses when Steam is not running and reports the failure', async () => {
    steam.isSteamRunning.mockReturnValue(false)
    const seen: Record<string, string>[] = []
    votes.onFailedVotesChange((failed) => seen.push(failed))
    await expect(votes.voteOnItemAndConfirm(8n, true)).rejects.toThrow(/Steam is not running/)
    expect(votes.getFailedVotes()['8']).toMatch(/Like failed after 4 attempts/)
    expect(seen.length).toBeGreaterThan(0)
  })

  it('retries a failing call and succeeds on a later attempt', async () => {
    let tries = 0
    steam.steamCall.mockImplementation((method) => {
      if (method === 'hasMethod') return Promise.resolve(true)
      if (++tries < 3) return Promise.reject(new Error('flaky'))
      return Promise.resolve(undefined)
    })
    await expect(votes.voteOnItemAndConfirm(9n, true)).resolves.toBe(true)
    expect(tries).toBe(3)
  })

  it('reports offline Steam without retrying the call', async () => {
    steam.isSteamOnline.mockResolvedValue(false)
    await expect(votes.voteOnItemAndConfirm(10n, false)).rejects.toThrow(/offline/)
    expect(votes.getFailedVotes()['10']).toMatch(/Dislike failed/)
  })

  it('forgets a failure once the item shows up in the matching list', async () => {
    steam.isSteamRunning.mockReturnValue(false)
    await votes.voteOnItemAndConfirm(11n, true).catch(() => undefined)
    expect(votes.getFailedVotes()['11']).toBeDefined()
    liked().ids.add('11')
    expect(votes.getFailedVotes()['11']).toBeUndefined()
  })
})

describe('refreshItemVote', () => {
  it('is null without a running or online Steam', async () => {
    steam.isSteamRunning.mockReturnValue(false)
    await expect(votes.refreshItemVote(1n)).resolves.toBeNull()
    steam.isSteamRunning.mockReturnValue(true)
    steam.isSteamOnline.mockResolvedValue(false)
    await expect(votes.refreshItemVote(1n)).resolves.toBeNull()
  })

  it('applies the per-item answer to both lists', async () => {
    steam.steamCall.mockImplementation((method) =>
      Promise.resolve(method === 'hasMethod' ? true : { votedUp: true, votedDown: false })
    )
    await expect(votes.refreshItemVote(3n)).resolves.toBe(true)
    expect(liked().has('3')).toBe(true)
    expect(disliked().has('3')).toBe(false)
  })

  it('is null when the check fails', async () => {
    steam.steamCall.mockImplementation((method) =>
      method === 'hasMethod' ? Promise.resolve(true) : Promise.reject(new Error('nope'))
    )
    await expect(votes.refreshItemVote(4n)).resolves.toBeNull()
  })
})

describe('favorites', () => {
  it('adds a favorite and records it', async () => {
    await expect(votes.setFavorite(20n, true)).resolves.toBe(true)
    expect(steam.steamCall).toHaveBeenCalledWith('workshop.addFavorite', expect.anything(), 20n)
    expect(favorites().recorded).toEqual([['20', true]])
  })

  it('removes a favorite through the matching method', async () => {
    await votes.setFavorite(21n, false)
    expect(steam.steamCall).toHaveBeenCalledWith('workshop.removeFavorite', expect.anything(), 21n)
  })

  it('keeps a failed change in the status until the list agrees', async () => {
    steam.isSteamRunning.mockReturnValue(false)
    const statuses: unknown[] = []
    votes.onFavoriteStatusChange((s) => statuses.push(s))
    await expect(votes.setFavorite(22n, true)).rejects.toThrow(/Could not reach Steam to favorite/)
    expect(votes.getFavoriteStatus().failed['22'].add).toBe(true)
    expect(statuses.length).toBe(1)
    favorites().ids.add('22')
    expect(votes.getFavoriteStatus().failed['22']).toBeUndefined()
  })

  it('marks a change that did not stick after the read-back', () => {
    const statuses: { failed: Record<string, { readBack: boolean }> }[] = []
    votes.onFavoriteStatusChange((s) => statuses.push(s as never))
    favorites().verifiedCb!('30', true, false)
    expect(statuses.at(-1)!.failed['30'].readBack).toBe(true)
    favorites().verifiedCb!('30', true, true)
    expect(statuses.at(-1)!.failed['30']).toBeUndefined()
  })

  it('lists ids from the caches', async () => {
    favorites().ids.add('1')
    liked().ids.add('2')
    disliked().ids.add('3')
    expect(votes.getFavoriteItemIds()).toEqual(['1'])
    await expect(votes.getVotedUpItemIds()).resolves.toEqual(['2'])
    expect(votes.getVotedDownItemIds()).toEqual(['3'])
  })
})

describe('list crawling', () => {
  function page(ids: bigint[], total: number) {
    return { items: ids.map((publishedFileId) => ({ publishedFileId })), returnedResults: ids.length, totalResults: total }
  }

  it('reads every page of a list and reports each page', async () => {
    steam.workshopCall.mockImplementation((_m, pageNo) => {
      const n = pageNo as number
      return Promise.resolve(page([BigInt(n * 10), BigInt(n * 10 + 1)], 5))
    })
    const pages: string[][] = []
    const ids = await liked().source.crawl(7, (p) => pages.push(p))
    expect([...ids].sort()).toEqual(['10', '11', '20', '21', '30', '31'])
    expect(pages).toHaveLength(3)
  })

  it('stops after the first page when it holds everything', async () => {
    steam.workshopCall.mockResolvedValue(page([1n], 1))
    const ids = await liked().source.crawl(7, () => undefined)
    expect([...ids]).toEqual(['1'])
    expect(steam.workshopCall).toHaveBeenCalledTimes(1)
  })

  it('retries a page that fails and then gives up', async () => {
    steam.workshopCall.mockRejectedValue(new Error('down'))
    await expect(liked().source.crawl(7, () => undefined)).rejects.toThrow('down')
    expect(steam.workshopCall).toHaveBeenCalledTimes(3)
  })

  it('passes the account id and the sync check to the cache', () => {
    expect(liked().source).toMatchObject({ canSync: steam.isSteamRunning, getAccountId: steam.getLocalAccountId })
  })
})

describe('startUserListSync', () => {
  it('forwards list changes and syncs on a timer, once', () => {
    vi.useFakeTimers()
    const listeners = { onLikedChange: vi.fn<(ids: string[]) => void>(), onDislikedChange: vi.fn<(ids: string[]) => void>(), onFavoritesChange: vi.fn<(ids: string[]) => void>() }
    votes.startUserListSync(listeners)
    votes.startUserListSync(listeners)
    liked().changeCb!(['a'])
    favorites().changeCb!(['b'])
    expect(listeners.onLikedChange).toHaveBeenCalledWith(['a'])
    expect(listeners.onFavoritesChange).toHaveBeenCalledWith(['b'])
    vi.advanceTimersByTime(21_000)
    expect(liked().syncs).toBe(1)
    vi.advanceTimersByTime(10 * 60 * 1000)
    expect(favorites().syncs).toBe(2)
    vi.useRealTimers()
  })
})
