import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'events'
import { encodeBigInts } from '../steam-host-protocol'

class FakeHost extends EventEmitter {
  requests: { id: number; method: string }[] = []
  answered = new Set<number>()
  kill = vi.fn<() => void>(() => {
    this.emit('exit', null)
  })
  postMessage(message: { id: number; method: string }): void {
    this.requests.push(message)
  }
  answer(id: number, result: unknown): void {
    this.emit('message', encodeBigInts({ id, result }))
  }
  report(id: number, progress: unknown): void {
    this.emit('message', encodeBigInts({ id, progress }))
  }
}

const hosts: FakeHost[] = []

vi.mock('electron', () => ({
  app: { on: vi.fn<() => void>() },
  utilityProcess: {
    fork: () => {
      const host = new FakeHost()
      hosts.push(host)
      return host
    }
  }
}))
vi.mock('./config.service', () => ({ getSteamIdentity: () => 'wallpaper-engine' }))
vi.mock('electron-store', () => ({
  default: class {
    private data: Record<string, unknown>
    constructor(opts: { defaults: Record<string, unknown> }) {
      this.data = structuredClone(opts.defaults)
    }
    get(key: string): unknown {
      return this.data[key]
    }
    set(key: string, value: unknown): void {
      this.data[key] = value
    }
  }
}))
vi.mock('fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs')>()
  return {
    ...actual,
    readFileSync: (file: string, ...rest: unknown[]) => {
      if (String(file).endsWith('steam.pid')) return '4242'
      if (file === '/proc/4242/comm') return 'steam\n'
      return (actual.readFileSync as (...args: unknown[]) => unknown)(file, ...rest)
    }
  }
})

const steam = await import('./steam.service')
const { resetAuthorThrottle } = await import('./steam-author')

const window = {
  isDestroyed: () => false,
  isVisible: () => true,
  isMinimized: () => false,
  on: () => {}
} as never

async function untilRequest(host: FakeHost, method: string): Promise<{ id: number }> {
  await vi.waitFor(() => { expect(host.requests.some((r) => r.method === method)).toBe(true) })
  return host.requests.find((r) => r.method === method)!
}

describe('a Steam request that never answers', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    steam.bindSteamToWindow(window)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('drops the host that did not answer and starts a new one for the next request', async () => {
    const first = steam.getLocalAccountId()
    await vi.waitFor(() => { expect(hosts).toHaveLength(1) })
    hosts[0].answer((await untilRequest(hosts[0], 'init')).id, null)
    await untilRequest(hosts[0], 'workshop.getSubscribedItems').catch(() => undefined)
    await untilRequest(hosts[0], 'localplayer.getSteamId')

    const failure = first.then(() => new Error('answered'), (err: Error) => err)
    await vi.advanceTimersByTimeAsync(60_000)
    expect((await failure).message).toMatch(/timed out/)
    expect(hosts[0].kill).toHaveBeenCalledTimes(1)

    const second = steam.getLocalAccountId()
    await vi.waitFor(() => { expect(hosts).toHaveLength(2) })
    hosts[1].answer((await untilRequest(hosts[1], 'init')).id, null)
    const request = await untilRequest(hosts[1], 'localplayer.getSteamId')
    hosts[1].answer(request.id, { accountId: 7 })
    expect(await second).toBe(7)
  })
})

describe('a Steam call that reports progress (an upload)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    steam.bindSteamToWindow(window)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  async function startUpload(onProgress: (value: unknown) => void): Promise<{ host: FakeHost; id: number; done: Promise<unknown> }> {
    const known = new Set(hosts.flatMap((h) => h.requests.filter((r) => r.method === 'uploadItem')))
    const done = steam.steamCallWithProgress('uploadItem', [1n, {}, 431960], onProgress)
    // a host from an earlier test may still be connected, a new one has to be initialised first
    await vi.waitFor(() => {
      const fresh = hosts.find((h) => h.requests.some((r) => r.method === 'init' && !h.answered.has(r.id)))
      if (fresh) {
        fresh.answered.add(fresh.requests.find((r) => r.method === 'init')!.id)
        fresh.answer(fresh.requests.find((r) => r.method === 'init')!.id, null)
      }
      expect(hosts.some((h) => h.requests.some((r) => r.method === 'uploadItem' && !known.has(r)))).toBe(true)
    })
    const host = hosts.find((h) => h.requests.some((r) => r.method === 'uploadItem' && !known.has(r)))!
    const request = host.requests.find((r) => r.method === 'uploadItem' && !known.has(r))!
    return { host, id: request.id, done }
  }

  it('lives longer than a plain call while it keeps reporting, and returns the result', async () => {
    const seen: unknown[] = []
    const { host, id, done } = await startUpload((value) => seen.push(value))
    for (let minute = 1; minute <= 5; minute++) {
      await vi.advanceTimersByTimeAsync(50_000)
      host.report(id, { status: 3, progress: BigInt(minute), total: 5n })
    }
    host.answer(id, { itemId: 9n, needsToAcceptAgreement: false })
    expect(await done).toEqual({ itemId: 9n, needsToAcceptAgreement: false })
    expect(seen).toHaveLength(5)
    expect(host.kill).not.toHaveBeenCalled()
  })

  it('gives up and drops the host when it stops reporting', async () => {
    const { host, done } = await startUpload(() => {})
    const failure = done.then(() => new Error('answered'), (err: Error) => err)
    await vi.advanceTimersByTimeAsync(119_000)
    expect(host.kill).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2_000)
    expect((await failure).message).toMatch(/timed out/)
    expect(host.kill).toHaveBeenCalledTimes(1)
  })
})

describe('author lookups under a Steam rate limit', () => {
  const xml = '<steamID><![CDATA[Maker]]></steamID><avatarFull><![CDATA[https://x/a.jpg]]></avatarFull>'

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    resetAuthorThrottle()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('stops asking after a 429 and answers null until the cooldown ends', async () => {
    const fetchMock = vi.fn<() => Promise<Response>>(() =>
      Promise.resolve(new Response('', { status: 429, headers: { 'retry-after': '120' } }))
    )
    vi.stubGlobal('fetch', fetchMock)
    expect(await steam.getAuthorInfo('76561190000000001')).toBeNull()
    expect(await steam.getAuthorInfo('76561190000000002')).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    vi.setSystemTime(Date.now() + 121_000)
    fetchMock.mockImplementation(() => Promise.resolve(new Response(xml, { status: 200 })))
    expect(await steam.getAuthorInfo('76561190000000002')).toMatchObject({ name: 'Maker' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('does not refetch an author whose lookup failed a moment ago', async () => {
    const fetchMock = vi.fn<() => Promise<Response>>(() => Promise.resolve(new Response('', { status: 500 })))
    vi.stubGlobal('fetch', fetchMock)
    await expect(steam.getAuthorInfo('76561190000000003')).rejects.toThrow('HTTP 500')
    expect(await steam.getAuthorInfo('76561190000000003')).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
