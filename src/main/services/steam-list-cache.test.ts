import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { on: () => {} } }))
vi.mock('electron-store', () => ({
  default: class {
    private data: Record<string, unknown>
    constructor(opts: { defaults: Record<string, unknown> }) {
      this.data = structuredClone(opts.defaults)
    }
    get(key: string): unknown {
      return this.data[key]
    }
    get store(): Record<string, unknown> {
      return this.data
    }
    set(key: string | Record<string, unknown>, value?: unknown): void {
      Object.assign(this.data, typeof key === 'string' ? { [key]: value } : key)
    }
  }
}))

import { SteamListCache, type ListSource, type VerifyListener } from './steam-list-cache'

function source(lists: string[][], accountIds: number[] = [1]): ListSource & { syncs: number } {
  const src = {
    syncs: 0,
    canSync: () => true,
    getAccountId: async () => accountIds[Math.min(src.syncs, accountIds.length - 1)],
    crawl: async (_account: number, onPage: (ids: string[]) => void) => {
      const ids = lists[Math.min(src.syncs, lists.length - 1)]
      src.syncs++
      onPage(ids)
      return new Set(ids)
    }
  }
  return src
}

async function sync(cache: SteamListCache): Promise<void> {
  ;(cache as unknown as { store: { set: (k: string, v: number) => void } }).store.set('lastFullSync', 0)
  cache.maybeSync()
  await vi.waitFor(() => { expect((cache as unknown as { syncInFlight: boolean }).syncInFlight).toBe(false) })
}

describe('SteamListCache', () => {
  it('drops an id only after two crawls in a row miss it', async () => {
    const cache = new SteamListCache('Test', 'test', source([['a', 'b'], ['a'], ['a']]))
    await sync(cache)
    expect(cache.list().sort()).toEqual(['a', 'b'])
    await sync(cache)
    expect(cache.has('b')).toBe(true)
    await sync(cache)
    expect(cache.has('b')).toBe(false)
  })

  it('keeps what Steam dropped when told to, until told otherwise', async () => {
    let keep = true
    const cache = new SteamListCache('Test', 'test', { ...source([['a', 'b'], ['a']]), keep: () => keep })
    for (let i = 0; i < 4; i++) await sync(cache)
    expect(cache.applyCheck('b', false)).toBe(false)
    expect(cache.list().sort()).toEqual(['a', 'b'])
    keep = false
    await sync(cache)
    await sync(cache)
    expect(cache.list()).toEqual(['a'])
  })

  it('brings the kept ids back with their Steam account', async () => {
    let account = 1
    const cache = new SteamListCache('Test', 'test', { ...source([['a'], ['z'], []]), getAccountId: async () => account, keep: () => true })
    await sync(cache)
    account = 2
    await sync(cache)
    expect(cache.list()).toEqual(['z'])
    account = 1
    await sync(cache)
    expect(cache.list()).toEqual(['a'])
  })

  it('reads the list of another account from a file without pending changes', () => {
    const cache = new SteamListCache('Test', 'test', { ...source([[]]), canSync: () => false })
    ;(cache as unknown as { store: { set: (value: Record<string, unknown>) => void } }).store.set({ accountId: 1, otherAccounts: { 2: ['z'] }, otherPending: {} })
    cache.useAccount(2)
    expect(cache.list()).toEqual(['z'])
  })

  it('puts a change made right after an account switch into the new list, and saves the whole old one', async () => {
    let account = 1
    const other = new Set<string>()
    const cache = new SteamListCache('Test', 'test', { ...source([['a', 'b'], []]), getAccountId: async () => account, keep: () => true, replaced: (id) => other.has(id) })
    await sync(cache)
    account = 2
    other.add('b')
    cache.useAccount(2)
    cache.record('x', true)
    await sync(cache)
    expect(cache.list()).toEqual(['x'])
    other.clear()
    account = 1
    await sync(cache)
    expect(cache.list().sort()).toEqual(['a', 'b'])
  })

  it('keeps both lists apart when an account switch cannot be saved', () => {
    const cache = new SteamListCache('Test', 'test', { ...source([[]]), keep: () => true })
    cache.useAccount(1)
    cache.record('a', true)
    const { store } = cache as unknown as { store: { set: (value: Record<string, unknown>) => void } }
    vi.spyOn(store, 'set').mockImplementationOnce(() => { throw new Error('no space left') })
    expect(() => { cache.useAccount(2) }).toThrow('no space left')
    cache.useAccount(2)
    expect(cache.list()).toEqual([])
    cache.useAccount(1)
    expect(cache.list()).toEqual(['a'])
  })

  it('stops a crawl of the account that was left', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    let account = 1
    const cache: SteamListCache = new SteamListCache('Test', 'test', {
      canSync: () => true,
      getAccountId: async () => account,
      crawl: async (id, onPage) => {
        if (id === 2) return new Set()
        onPage(['a'])
        account = 2
        cache.useAccount(2)
        onPage(['b'])
        return new Set(['a', 'b'])
      }
    })
    await sync(cache)
    expect(cache.list()).toEqual([])
  })

  it('tells about the ids a short crawl found, also when it fails halfway', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const onChange = vi.fn<(ids: string[]) => void>()
    const src = source([['a'], ['a', 'b'], ['a', 'b']])
    const cache = new SteamListCache('Test', 'test', src)
    cache.onChange(onChange)
    for (let i = 0; i < 3; i++) await sync(cache)
    src.crawl = async (_account, onPage) => {
      onPage(['c'])
      throw new Error('window hidden')
    }
    await sync(cache)
    expect(onChange.mock.calls).toEqual([[['a']], [['a', 'b']], [['a', 'b', 'c']]])
  })

  it('reads the list of another account as soon as it is noticed', async () => {
    let account = 1
    const cache = new SteamListCache('Test', 'test', { ...source([['a'], ['z']]), getAccountId: async () => account })
    await sync(cache)
    account = 2
    cache.useAccount(2)
    expect(cache.list()).toEqual([])
    await vi.waitFor(() => { expect(cache.list()).toEqual(['z']) })
  })

  it('looks the setting up once per crawl, not for every id that is missing', async () => {
    const keep = vi.fn<() => boolean>(() => true)
    const ids = Array.from({ length: 50 }, (_, i) => String(i))
    const cache = new SteamListCache('Test', 'test', { ...source([ids, []]), keep })
    await sync(cache)
    keep.mockClear()
    await sync(cache)
    expect(cache.list()).toHaveLength(50)
    expect(keep).toHaveBeenCalledTimes(1)
  })

  it('drops many ids with one message', async () => {
    const onChange = vi.fn<(ids: string[]) => void>()
    const cache = new SteamListCache('Test', 'test', source([['a', 'b', 'c']]))
    await sync(cache)
    cache.onChange(onChange)
    cache.drop(['a', 'b', 'x'])
    cache.drop(['x'])
    expect(onChange.mock.calls).toEqual([[['c']]])
  })

  it('does not take a dropped id back from a crawl that read it before', async () => {
    const cache: SteamListCache = new SteamListCache('Test', 'test', {
      canSync: () => true,
      getAccountId: async () => 1,
      crawl: async (_account, onPage) => {
        onPage(['a', 'b'])
        cache.drop(['b'])
        onPage(['b'])
        return new Set(['a', 'b'])
      }
    })
    await sync(cache)
    expect(cache.list()).toEqual(['a'])
  })

  it.each([
    ['is opened', 11_000],
    ['waits for the slow end of the crawl', 16 * 60_000]
  ])('keeps a dropped id out of the crawl that read it before while the wallpaper %s', async (_what, later) => {
    vi.useFakeTimers()
    const cache: SteamListCache = new SteamListCache('Test', 'test', {
      canSync: () => true,
      getAccountId: async () => 1,
      crawl: async (_account, onPage) => {
        onPage(['a', 'b'])
        cache.drop(['b'])
        vi.setSystemTime(Date.now() + later)
        if (later < 60_000) cache.applyCheck('b', false)
        return new Set(['a', 'b'])
      }
    })
    cache.maybeSync()
    await vi.advanceTimersByTimeAsync(0)
    vi.useRealTimers()
    expect(cache.list()).toEqual(['a'])
  })

  it.each([
    ['dropped', (cache: SteamListCache) => { cache.drop(['b']) }],
    ['found gone when its wallpaper is opened', (cache: SteamListCache) => { cache.applyCheck('b', false) }]
  ])('does not take an id back from a list that lags once it was %s', async (_what, lose) => {
    vi.useFakeTimers()
    const cache = new SteamListCache('Test', 'test', source([['a', 'b']]))
    await sync(cache)
    lose(cache)
    vi.setSystemTime(Date.now() + 11_000)
    cache.applyCheck('b', false)
    await sync(cache)
    vi.useRealTimers()
    expect(cache.list()).toEqual(['a'])
  })

  it.each([true, false])('remembers a fresh change while another account is logged in, votes kept: %s', async (keep) => {
    vi.useFakeTimers()
    let account = 1
    const src = source([['old']])
    const cache = new SteamListCache('Test', 'test', { ...src, getAccountId: async () => account, keep: () => keep })
    await sync(cache)
    cache.record('old', false)
    cache.record('new', true)
    for (account of [2, 1]) {
      vi.setSystemTime(Date.now() + 60_000)
      cache.useAccount(account)
      await sync(cache)
    }
    vi.useRealTimers()
    expect(cache.list()).toEqual(['new'])
  })

  it('gives a kept id up once another list took it over', async () => {
    const other = new Set<string>()
    const cache = new SteamListCache('Test', 'test', { ...source([['a', 'b'], []]), keep: () => true, replaced: (id) => other.has(id) })
    await sync(cache)
    other.add('b')
    await sync(cache)
    await sync(cache)
    expect(cache.list()).toEqual(['a'])
  })

  it('keeps a vote that is in both lists when Steam has neither', async () => {
    const other = new Set(['b'])
    const cache = new SteamListCache('Test', 'test', { ...source([['a', 'b']]), keep: () => true, replaced: (id) => other.has(id) })
    await sync(cache)
    cache.applyCheck('b', false)
    expect(cache.has('b')).toBe(true)
    cache.applyCheck('b', false, true)
    expect(cache.list()).toEqual(['a'])
  })

  it('does not store a crawl whose account was left after its last page', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const src = source([['a'], []])
    let account = 1
    src.getAccountId = async () => account
    const cache = new SteamListCache('Test', 'test', src)
    const crawl = src.crawl
    src.crawl = async (...args) => {
      const ids = await crawl(...args)
      account = 2
      cache.useAccount(2)
      return ids
    }
    await sync(cache)
    expect(cache.list()).toEqual([])
  })

  it('keeps a local change over a crawl that has not caught up', async () => {
    const cache = new SteamListCache('Test', 'test', source([['a']]))
    cache.record('new', true)
    cache.record('a', false)
    await sync(cache)
    expect(cache.has('new')).toBe(true)
    expect(cache.has('a')).toBe(false)
  })

  it('lets a fresh local change win over the per-item check', () => {
    const cache = new SteamListCache('Test', 'test', source([[]]))
    cache.record('x', true)
    expect(cache.applyCheck('x', false)).toBe(true)
    expect(cache.has('x')).toBe(true)
  })

  it('reads the new account right after a crawl the switch cut short', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    let account = 1
    const crawled: number[] = []
    const cache: SteamListCache = new SteamListCache('Test', 'test', {
      canSync: () => true,
      getAccountId: async () => account,
      crawl: async (id, onPage) => {
        crawled.push(id)
        if (id === 1) {
          account = 2
          cache.useAccount(2)
        }
        const ids = id === 1 ? ['a'] : ['z']
        onPage(ids)
        return new Set(ids)
      }
    })
    cache.maybeSync()
    await vi.waitFor(() => { expect(cache.list()).toEqual(['z']) })
    expect(crawled).toEqual([1, 2])
  })

  it('starts over when the Steam account changes', async () => {
    const onChange = vi.fn<(ids: string[]) => void>()
    const cache = new SteamListCache('Test', 'test', source([['a'], ['z']], [1, 2]))
    cache.onChange(onChange)
    await sync(cache)
    await sync(cache)
    expect(cache.list()).toEqual(['z'])
    expect(onChange).toHaveBeenCalled()
  })

  it('notices another account before the next full sync is due', async () => {
    const accounts = [1, 1, 2]
    const src = source([['a'], ['z']])
    src.getAccountId = async () => accounts.shift() ?? 2
    const cache = new SteamListCache('Test', 'test', src)
    await sync(cache)
    cache.maybeSync()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(cache.list()).toEqual(['a'])
    cache.maybeSync()
    await vi.waitFor(() => { expect(cache.list()).toEqual(['z']) })
  })

  it('tries again soon when the first crawl of another account fails', async () => {
    vi.useFakeTimers()
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    let account = 1
    let fails = false
    const src = source([['a'], ['z']])
    const crawl = src.crawl
    src.getAccountId = async () => account
    src.crawl = async (...args) => {
      if (fails) throw new Error('window hidden')
      return crawl(...args)
    }
    const cache = new SteamListCache('Test', 'test', src)
    cache.maybeSync()
    await vi.advanceTimersByTimeAsync(5000)
    account = 2
    fails = true
    cache.maybeSync()
    await vi.advanceTimersByTimeAsync(5000)
    expect((cache as unknown as { store: { store: { up: string[] } } }).store.store.up).toEqual([])
    fails = false
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    cache.maybeSync()
    await vi.advanceTimersByTimeAsync(10)
    expect(cache.list()).toEqual(['z'])
    vi.useRealTimers()
  })

  describe('read-back', () => {
    afterEach(() => {
      vi.useRealTimers()
    })

    it('confirms a change once the crawled list shows it', async () => {
      vi.useFakeTimers()
      const src = source([[], ['fav']])
      const cache = new SteamListCache('Test', 'test', src)
      const onVerified = vi.fn<VerifyListener>()
      cache.onVerified(onVerified)
      cache.record('fav', true)
      expect(cache.unverified()).toEqual(['fav'])

      await vi.advanceTimersByTimeAsync(15_000)
      expect(src.syncs).toBe(1)
      expect(onVerified).not.toHaveBeenCalled()
      expect(cache.has('fav')).toBe(true)

      await vi.advanceTimersByTimeAsync(45_000)
      expect(src.syncs).toBe(2)
      expect(onVerified).toHaveBeenCalledWith('fav', true, true)
      expect(cache.unverified()).toEqual([])

      await vi.advanceTimersByTimeAsync(30 * 60_000)
      expect(src.syncs).toBe(2)
    })

    it('gives up on a change the list still contradicts after the pending TTL', async () => {
      vi.useFakeTimers()
      const src = source([['gone']])
      const cache = new SteamListCache('Test', 'test', src)
      const onVerified = vi.fn<VerifyListener>()
      cache.onVerified(onVerified)
      cache.record('gone', false)

      await vi.advanceTimersByTimeAsync(10 * 60_000)
      expect(onVerified).not.toHaveBeenCalled()
      expect(cache.has('gone')).toBe(false)

      await vi.advanceTimersByTimeAsync(6 * 60_000)
      expect(onVerified).toHaveBeenCalledWith('gone', false, false)
      expect(cache.has('gone')).toBe(true)
    })

    it('reports a refused change when the list already shows what Steam has', async () => {
      vi.useFakeTimers()
      for (const [listed, up] of [[[], true], [['x'], false]] as const) {
        const cache = new SteamListCache('Test', 'test', source([[...listed]]))
        const shown: boolean[] = []
        cache.onVerified((id) => { shown.push(cache.has(id)) })
        cache.record('x', up)
        await vi.advanceTimersByTimeAsync(16 * 60_000)
        expect(shown).toEqual([!up])
      }
    })

    it('waits for Steam before reading back', async () => {
      vi.useFakeTimers()
      const src = source([['fav']])
      let running = false
      src.canSync = () => running
      const cache = new SteamListCache('Test', 'test', src)
      const onVerified = vi.fn<VerifyListener>()
      cache.onVerified(onVerified)
      cache.record('fav', true)

      await vi.advanceTimersByTimeAsync(2 * 60_000)
      expect(src.syncs).toBe(0)
      running = true
      await vi.advanceTimersByTimeAsync(60_000)
      expect(onVerified).toHaveBeenCalledWith('fav', true, true)
    })
  })
})
