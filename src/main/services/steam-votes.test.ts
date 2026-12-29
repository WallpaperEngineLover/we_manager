import { beforeEach, describe, expect, it, vi } from 'vitest'
import { IpcChannels } from '@shared/ipc-channels'

vi.mock('timers/promises', () => ({ setTimeout: () => Promise.resolve() }))

const caches = vi.hoisted(() => {
  const all = new Map<string, FakeCache>()
  class FakeCache {
    ids = new Set<string>()
    recorded: [string, boolean][] = []
    checked: [string, boolean, boolean][] = []
    changeCb: ((ids: string[]) => void) | null = null
    verifiedCb: ((id: string, add: boolean, confirmed: boolean) => void) | null = null
    syncs = 0
    account: number | null = null
    drops = 0
    constructor(
      public name: string,
      _file: string,
      public source: { getAccountId: () => Promise<number>; crawl: (accountId: number, onPage: (ids: string[]) => void) => Promise<Set<string>> }
    ) {
      all.set(name, this)
    }
    has(id: string) { return this.ids.has(id) }
    list() { return [...this.ids] }
    useAccount(accountId: number) { this.account = accountId }
    record(id: string, add: boolean) { this.recorded.push([id, add]); if (add) this.ids.add(id); else this.ids.delete(id) }
    applyCheck(id: string, present: boolean, replaced: boolean) { this.checked.push([id, present, replaced]); if (present) this.ids.add(id); else this.ids.delete(id); return present }
    drop(ids: string[]) { this.drops++; for (const id of ids) this.ids.delete(id) }
    unverified() { return ['pending'] }
    onChange(cb: (ids: string[]) => void) { this.changeCb = cb }
    onVerified(cb: (id: string, add: boolean, confirmed: boolean) => void) { this.verifiedCb = cb }
    maybeSync() { this.syncs++ }
  }
  return { all, FakeCache }
})

vi.mock('./steam-list-cache', () => ({ SteamListCache: caches.FakeCache }))

const config = vi.hoisted(() => ({ keep: false }))
vi.mock('./config.service', () => ({ getKeepVotes: () => config.keep }))

interface Lost { id: string; up: boolean; ageMs: number }
const checks = vi.hoisted(() => ({ added: [] as [string, boolean, number][], again: [] as string[], lose: undefined as ((lost: Lost[]) => void) | undefined, getAccountId: undefined as (() => Promise<number>) | undefined, runs: 0 }))
vi.mock('./vote-check', () => ({
  VoteChecks: class {
    constructor(source: { getAccountId: () => Promise<number> }, onLost: (lost: Lost[]) => void) {
      checks.getAccountId = source.getAccountId
      checks.lose = onLost
    }
    add(id: string, up: boolean, accountId: number) { checks.added.push([id, up, accountId]) }
    recheck(id: string) { checks.again.push(id) }
    run() { checks.runs++; return Promise.resolve() }
  }
}))

const steam = vi.hoisted(() => ({
  steamCall: vi.fn<(method: string, ...args: unknown[]) => Promise<unknown>>(),
  workshopCall: vi.fn<(method: string, ...args: unknown[]) => Promise<unknown>>(),
  isSteamRunning: vi.fn<() => boolean>(() => true),
  isSteamOnline: vi.fn<() => Promise<boolean>>(() => Promise.resolve(true)),
  getLocalAccountId: vi.fn<() => Promise<number>>(() => Promise.resolve(7))
}))
vi.mock('./steam.service', () => steam)
const sent = vi.hoisted(() => vi.fn<(channel: string, payload: unknown) => void>())
vi.mock('../utils/notifyWindow', () => ({ sendToRenderer: sent }))

const votes = await import('./steam-votes')
const payloads = (channel: string) => sent.mock.calls.filter(([c]) => c === channel).map(([, payload]) => payload)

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
    c.checked = []
    c.syncs = 0
  }
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

describe('voteOnItemAndConfirm', () => {
  it('votes through the patched api and records the vote in both lists', async () => {
    await expect(votes.voteOnItemAndConfirm(5n, true)).resolves.toBeUndefined()
    expect(steam.steamCall).toHaveBeenCalledWith('workshop.voteItem', 5n, true)
    expect(liked().recorded).toEqual([['5', true]])
    expect(disliked().recorded).toEqual([['5', false]])
  })

  it('refuses when Steam is not running and reports the failure', async () => {
    steam.isSteamRunning.mockReturnValue(false)
    await expect(votes.voteOnItemAndConfirm(8n, true)).rejects.toThrow(/Steam is not running/)
    expect(votes.getFailedVotes()['8']).toMatch(/Like failed after 4 attempts/)
    expect(payloads(IpcChannels.EVENT_FAILED_VOTES_CHANGED).length).toBeGreaterThan(0)
  })

  it('retries a failing call and succeeds on a later attempt', async () => {
    let tries = 0
    steam.steamCall.mockImplementation((method) => {
      if (method === 'hasMethod') return Promise.resolve(true)
      if (++tries < 3) return Promise.reject(new Error('flaky'))
      return Promise.resolve(undefined)
    })
    await expect(votes.voteOnItemAndConfirm(9n, true)).resolves.toBeUndefined()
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

async function failLike(id: bigint): Promise<void> {
  steam.isSteamRunning.mockReturnValue(false)
  await votes.voteOnItemAndConfirm(id, true).catch(() => undefined)
  steam.isSteamRunning.mockReturnValue(true)
}

describe('failed votes', () => {
  it('shows that a kept like could not be sent again, until Steam has it', async () => {
    config.keep = true
    liked().ids.add('50')
    await failLike(50n)
    config.keep = false
    expect(votes.getFailedVotes()['50']).toMatch(/Like failed/)
    steam.steamCall.mockImplementation((method) => Promise.resolve(method === 'hasMethod' ? true : { votedUp: true, votedDown: false }))
    await votes.refreshItemVote(50n)
    expect(payloads(IpcChannels.EVENT_FAILED_VOTES_CHANGED).at(-1)).not.toHaveProperty('50')
  })
})

describe('vote checks', () => {
  it('watches a vote Steam accepted', async () => {
    checks.added = []
    await votes.voteOnItemAndConfirm(40n, true)
    expect(checks.added).toEqual([['40', true, 7]])
    expect([liked().account, disliked().account]).toEqual([7, 7])
  })

  it('watches a vote although the window is hidden right after it', async () => {
    checks.added = []
    steam.steamCall.mockImplementation((method) => {
      if (method === 'workshop.voteItem') steam.getLocalAccountId.mockRejectedValueOnce(new Error('Steam is only used while the window is open'))
      return Promise.resolve(true)
    })
    await votes.voteOnItemAndConfirm(52n, true)
    expect(checks.added).toEqual([['52', true, 7]])
    steam.getLocalAccountId.mockReset().mockResolvedValue(7)
  })

  it('reports a like that is gone later', () => {
    liked().ids.add('41')
    checks.lose!([{ id: '41', up: true, ageMs: 15 * 60_000 }])
    expect(liked().has('41')).toBe(false)
    expect(votes.getFailedVotes()['41']).toMatch(/gone when checked 15 minutes later/)
    expect(payloads(IpcChannels.EVENT_VOTES_LOST)).toEqual([{ ids: ['41'], kept: false }])
  })

  it('forgets a loss found while the vote is cast again', async () => {
    steam.steamCall.mockImplementation((method) => {
      if (method === 'workshop.voteItem') checks.lose!([{ id: '49', up: true, ageMs: 60_000 }])
      return Promise.resolve(true)
    })
    await votes.voteOnItemAndConfirm(49n, true)
    expect(liked().has('49')).toBe(true)
    expect(payloads(IpcChannels.EVENT_FAILED_VOTES_CHANGED).at(-1)).not.toHaveProperty('49')
  })

  it('takes many lost votes out of their lists in one go', () => {
    const ids = ['43', '44', '45']
    for (const id of ids) liked().ids.add(id)
    disliked().ids.add('46')
    liked().drops = 0
    checks.lose!([...ids.map((id) => ({ id, up: true, ageMs: 60_000 })), { id: '46', up: false, ageMs: 60_000 }])
    expect([liked().list(), disliked().list(), liked().drops]).toEqual([[], [], 1])
    expect(Object.keys(votes.getFailedVotes())).toEqual(expect.arrayContaining([...ids, '46']))
  })

  it('only tells about a lost like when votes are kept', () => {
    config.keep = true
    liked().ids.add('42')
    checks.lose!([{ id: '42', up: true, ageMs: 60_000 }])
    config.keep = false
    expect(liked().has('42')).toBe(true)
    expect(votes.getFailedVotes()['42']).toBeUndefined()
    expect(payloads(IpcChannels.EVENT_VOTES_LOST)).toEqual([{ ids: ['42'], kept: true }])
  })

  it('does not call a like kept that left the list before votes were kept', () => {
    config.keep = true
    liked().ids.add('47')
    checks.lose!([{ id: '47', up: true, ageMs: 60_000 }, { id: '48', up: true, ageMs: 60_000 }])
    config.keep = false
    expect(liked().list()).toContain('47')
    expect(votes.getFailedVotes()).toHaveProperty('48')
    expect(votes.getFailedVotes()).not.toHaveProperty('47')
    expect(payloads(IpcChannels.EVENT_VOTES_LOST)).toEqual([{ ids: ['48'], kept: false }, { ids: ['47'], kept: true }])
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
    await expect(votes.refreshItemVote(3n)).resolves.toEqual({ liked: true, disliked: false })
    expect(liked().has('3')).toBe(true)
    expect(disliked().has('3')).toBe(false)
  })

  it('lets go of a kept vote only for the opposite one, and has a vote it saw checked again', async () => {
    checks.again = []
    for (const [id, votedUp, votedDown] of [[60n, true, false], [61n, false, true], [62n, false, false]] as const) {
      steam.steamCall.mockImplementation((method) => Promise.resolve(method === 'hasMethod' ? true : { votedUp, votedDown }))
      await votes.refreshItemVote(id)
    }
    expect(liked().checked).toEqual([['60', true, false], ['61', false, true], ['62', false, false]])
    expect(disliked().checked).toEqual([['60', false, true], ['61', true, false], ['62', false, false]])
    expect(checks.again).toEqual(['60', '61'])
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
    await expect(votes.setFavorite(20n, true)).resolves.toBeUndefined()
    expect(steam.steamCall).toHaveBeenCalledWith('workshop.addFavorite', expect.anything(), 20n)
    expect(favorites().recorded).toEqual([['20', true]])
  })

  it('removes a favorite through the matching method', async () => {
    await votes.setFavorite(21n, false)
    expect(steam.steamCall).toHaveBeenCalledWith('workshop.removeFavorite', expect.anything(), 21n)
  })

  it('keeps a failed change in the status until the list agrees', async () => {
    steam.isSteamRunning.mockReturnValue(false)
    await expect(votes.setFavorite(22n, true)).rejects.toThrow(/Could not reach Steam to favorite/)
    expect(votes.getFavoriteStatus().failed['22'].add).toBe(true)
    expect(payloads(IpcChannels.EVENT_FAVORITE_STATUS_CHANGED)).toHaveLength(1)
    favorites().ids.add('22')
    expect(votes.getFavoriteStatus().failed['22']).toBeUndefined()
  })

  it('marks a change that did not stick after the read-back', () => {
    const failed = () => (payloads(IpcChannels.EVENT_FAVORITE_STATUS_CHANGED).at(-1) as { failed: Record<string, { readBack: boolean }> }).failed
    favorites().verifiedCb!('30', true, false)
    expect(failed()['30'].readBack).toBe(true)
    favorites().verifiedCb!('30', true, true)
    expect(failed()['30']).toBeUndefined()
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

  it('passes the sync check to the cache', () => {
    expect(liked().source).toMatchObject({ canSync: steam.isSteamRunning })
  })

  it('moves both vote lists to the account a sync or a vote check finds', async () => {
    for (const [account, ask] of [[8, () => liked().source.getAccountId()], [9, () => disliked().source.getAccountId()], [10, () => checks.getAccountId!()]] as const) {
      steam.getLocalAccountId.mockResolvedValueOnce(account)
      await expect(ask()).resolves.toBe(account)
      expect([liked().account, disliked().account]).toEqual([account, account])
    }
  })
})

describe('startUserListSync', () => {
  it('forwards list changes and syncs on a timer, once', () => {
    vi.useFakeTimers()
    votes.startUserListSync()
    votes.startUserListSync()
    liked().changeCb!(['a'])
    favorites().changeCb!(['b'])
    expect(payloads(IpcChannels.EVENT_VOTED_IDS_CHANGED)).toEqual([['a']])
    expect(payloads(IpcChannels.EVENT_FAVORITE_IDS_CHANGED)).toEqual([['b']])
    vi.advanceTimersByTime(21_000)
    expect(liked().syncs).toBe(1)
    vi.advanceTimersByTime(10 * 60 * 1000)
    expect(favorites().syncs).toBe(2)
    vi.useRealTimers()
  })

  it('takes a failure back once the list shows the vote after all', async () => {
    await failLike(51n)
    expect(payloads(IpcChannels.EVENT_FAILED_VOTES_CHANGED).at(-1)).toHaveProperty('51')
    liked().ids.add('51')
    liked().changeCb!(['51'])
    expect(payloads(IpcChannels.EVENT_FAILED_VOTES_CHANGED).at(-1)).not.toHaveProperty('51')
  })
})
