import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'events'
import type { WorkshopItem } from '@shared/types'
import { encodeBigInts } from '../steam-host-protocol'
import { deleteUpload } from './workshop-uploads'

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
const blocked = vi.hoisted(() => ({ on: false }))
vi.mock('./config.service', () => ({ getSteamIdentity: () => 'wallpaper-engine', getSteamBlocked: () => blocked.on }))
const flatpak = vi.hoisted(() => ({ on: false, lookForSteam: () => {} }))
vi.mock('../utils/flatpak', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/flatpak')>()),
  isFlatpak: () => flatpak.on,
  isHostProcessRunning: () => {
    flatpak.lookForSteam()
    return true
  }
}))
vi.mock('../i18n', () => ({ t: (key: string) => key }))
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
const { setMainWindow } = await import('../utils/notifyWindow')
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

describe('a host that exits after its successor started', () => {
  it('fails only the requests that were its own', async () => {
    let visible = true
    const listeners: (() => void)[] = []
    steam.bindSteamToWindow({ ...(window as object), isVisible: () => visible, on: (_event: string, update: () => void) => listeners.push(update) } as never)
    const show = (value: boolean): void => {
      visible = value
      listeners[0]()
    }
    show(false)
    hosts.at(-1)?.emit('exit', null)
    show(true)

    const before = hosts.length
    const first = steam.getLocalAccountId()
    await vi.waitFor(() => { expect(hosts).toHaveLength(before + 1) })
    const old = hosts[before]
    old.kill.mockImplementation(() => {})
    old.answer((await untilRequest(old, 'init')).id, null)
    old.answer((await untilRequest(old, 'localplayer.getSteamId')).id, { accountId: 7 })
    expect(await first).toBe(7)

    show(false)
    expect(old.kill).toHaveBeenCalledTimes(1)
    show(true)
    const second = steam.getLocalAccountId()
    second.catch(() => {})
    await vi.waitFor(() => { expect(hosts).toHaveLength(before + 2) })
    const next = hosts[before + 1]
    const init = await untilRequest(next, 'init')
    old.emit('exit', 0)
    next.answer(init.id, null)
    next.answer((await untilRequest(next, 'localplayer.getSteamId')).id, { accountId: 8 })
    expect(await second).toBe(8)
  })
})

describe('a call to the Steam servers over an idle connection', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    hosts.at(-1)?.emit('exit', null)
    steam.bindSteamToWindow(window)
  })
  afterEach(() => {
    flatpak.on = false
    flatpak.lookForSteam = () => {}
    vi.useRealTimers()
  })

  async function call(method: string): Promise<FakeHost> {
    const result = steam.steamCall(method)
    const host = hosts.at(-1)!
    const init = host.requests.find((r) => r.method === 'init')!
    if (!host.answered.has(init.id)) {
      host.answered.add(init.id)
      host.answer(init.id, null)
    }
    await vi.waitFor(() => { expect(host.requests.at(-1)?.method).toBe(method) })
    host.answer(host.requests.at(-1)!.id, null)
    await result
    return host
  }

  it('connects again in the Flatpak, also when a local call answered just before', async () => {
    flatpak.on = true
    const first = await call('workshop.getAllItems')
    expect(await call('workshop.getAllItems')).toBe(first)
    vi.advanceTimersByTime(5000)
    expect(await call('workshop.state')).toBe(first)
    const second = await call('workshop.getUserItems')
    expect(second).not.toBe(first)
    expect(first.kill).toHaveBeenCalledTimes(1)
  })

  it.each(['workshop.getItem', 'workshop.getItems', 'workshop.getUserVote', 'workshop.voteItem', 'workshop.subscribe'])(
    'connects again before %s',
    async (method) => {
      flatpak.on = true
      const first = await call('workshop.getAllItems')
      vi.advanceTimersByTime(5000)
      const second = await call(method)
      expect(second).not.toBe(first)
      expect(await call('workshop.getAllItems')).toBe(second)
    }
  )

  it.each(['workshop.download', 'overlay.activateToWebPage', 'voteRaw', 'favoriteRaw', 'deleteItemRaw'])(
    'connects again before %s, which does not show that Steam is still there',
    async (method) => {
      flatpak.on = true
      const first = await call('workshop.getAllItems')
      vi.advanceTimersByTime(5000)
      const second = await call(method)
      expect(second).not.toBe(first)
      vi.advanceTimersByTime(600)
      expect(await call(method)).toBe(second)
      vi.advanceTimersByTime(600)
      expect(await call('workshop.getAllItems')).not.toBe(second)
    }
  )

  it.each(['localplayer.getSteamId', 'isOnline'])('asks %s over the connection the vote after it takes', async (method) => {
    flatpak.on = true
    const first = await call('workshop.getAllItems')
    vi.advanceTimersByTime(5000)
    const second = await call(method)
    expect(second).not.toBe(first)
    expect(await call('workshop.voteItem')).toBe(second)
  })

  async function secondHost(first: FakeHost): Promise<FakeHost> {
    await vi.waitFor(() => { expect(hosts.at(-1)).not.toBe(first) })
    const second = hosts.at(-1)!
    const init = await untilRequest(second, 'init')
    second.answered.add(init.id)
    second.answer(init.id, null)
    return second
  }

  it('leaves a local call its connection when looking for Steam takes until it counts as idle', async () => {
    flatpak.on = true
    steam.isSteamClientRunning()
    vi.advanceTimersByTime(4200)
    const first = await call('workshop.getAllItems')
    vi.advanceTimersByTime(600)
    const local = steam.steamCall('workshop.state')
    const { id } = await untilRequest(first, 'workshop.state')
    vi.advanceTimersByTime(200)
    flatpak.lookForSteam = () => { vi.advanceTimersByTime(500) }
    const search = steam.steamCall('workshop.getUserItems')
    expect(first.kill).not.toHaveBeenCalled()
    first.answer(id, 4)
    expect(await local).toBe(4)
    const second = await secondHost(first)
    second.answer((await untilRequest(second, 'workshop.getUserItems')).id, 'page')
    expect(await search).toBe('page')
  })

  it('is only ready once it has connected again', async () => {
    flatpak.on = true
    const first = await call('workshop.getAllItems')
    vi.advanceTimersByTime(5000)
    const local = steam.steamCall('workshop.state')
    const { id } = await untilRequest(first, 'workshop.state')
    const search = steam.steamCall('workshop.getUserItems')
    const ready = vi.fn<() => void>()
    const waiting = steam.whenHostReady().then(ready)
    first.answer(id, 4)
    await local
    await vi.waitFor(() => { expect(hosts.at(-1)).not.toBe(first) })
    expect(ready).not.toHaveBeenCalled()
    const second = await secondHost(first)
    await waiting
    second.answer((await untilRequest(second, 'workshop.getUserItems')).id, 'page')
    expect(await search).toBe('page')
  })

  it('still makes a call that was waiting when the window was hidden, but not once Steam is blocked', async () => {
    flatpak.on = true
    let visible = true
    const listeners: (() => void)[] = []
    steam.bindSteamToWindow({ ...(window as object), isVisible: () => visible, on: (_event: string, update: () => void) => listeners.push(update) } as never)
    const first = await call('workshop.getAllItems')
    vi.advanceTimersByTime(5000)
    const local = steam.steamCall('workshop.state')
    const { id } = await untilRequest(first, 'workshop.state')
    const vote = steam.steamCall('workshop.voteItem')
    vote.catch(() => {})
    visible = false
    listeners[0]()
    first.answer(id, 4)
    await local
    const second = await secondHost(first)
    second.answer((await untilRequest(second, 'workshop.voteItem')).id, 'voted')
    expect(await vote).toBe('voted')
    expect(second.kill).toHaveBeenCalledTimes(1)

    visible = true
    listeners[0]()
    const third = await call('workshop.getAllItems')
    vi.advanceTimersByTime(5000)
    const running = steam.steamCall('workshop.state')
    const request = await untilRequest(third, 'workshop.state')
    const refused = steam.steamCall('workshop.voteItem').then(() => 'voted', (err: Error) => err.message)
    blocked.on = true
    third.answer(request.id, 4)
    await running
    expect(await refused).toBe('steam.blocked')
    blocked.on = false
    expect(hosts.at(-1)).toBe(third)
  })

  it('waits for a local call under way, then connects again', async () => {
    flatpak.on = true
    const first = await call('workshop.getAllItems')
    vi.advanceTimersByTime(5000)
    const local = steam.steamCall('workshop.state')
    const { id } = await untilRequest(first, 'workshop.state')
    const search = steam.steamCall('workshop.getUserItems')
    expect(first.kill).not.toHaveBeenCalled()
    first.answer(id, 4)
    expect(await local).toBe(4)
    await vi.waitFor(() => { expect(hosts.at(-1)).not.toBe(first) })
    const second = hosts.at(-1)!
    const init = await untilRequest(second, 'init')
    second.answered.add(init.id)
    second.answer(init.id, null)
    second.answer((await untilRequest(second, 'workshop.getUserItems')).id, 'page')
    expect(await search).toBe('page')
  })

  it('is not held up by workers that keep asking locally', async () => {
    flatpak.on = true
    const first = await call('workshop.getAllItems')
    vi.advanceTimersByTime(5000)
    const local = (): Promise<unknown> => steam.steamCall('workshop.state')
    const running = local()
    const { id } = await untilRequest(first, 'workshop.state')
    const search = steam.steamCall('workshop.getUserItems')
    const later = local()
    await Promise.resolve()
    expect(first.requests.filter((r) => r.method === 'workshop.state')).toHaveLength(1)
    first.answer(id, 4)
    expect(await running).toBe(4)
    await vi.waitFor(() => { expect(hosts.at(-1)).not.toBe(first) })
    const second = hosts.at(-1)!
    const init = await untilRequest(second, 'init')
    second.answered.add(init.id)
    second.answer(init.id, null)
    second.answer((await untilRequest(second, 'workshop.getUserItems')).id, 'page')
    second.answer((await untilRequest(second, 'workshop.state')).id, 5)
    expect(await search).toBe('page')
    expect(await later).toBe(5)
  })

  it('leaves a connection alone that is still in use', async () => {
    flatpak.on = true
    const host = await call('workshop.getAllItems')
    vi.advanceTimersByTime(5000)
    const upload = steam.steamRequest('publish', [], () => {})
    const { id } = await untilRequest(host, 'publish')
    expect(await call('workshop.getAllItems')).toBe(host)
    host.answer(id, null)
    await upload
    expect(host.kill).not.toHaveBeenCalled()
  })

  it('connects again when the clock was set back meanwhile', async () => {
    flatpak.on = true
    const first = await call('workshop.getAllItems')
    vi.setSystemTime(Date.now() - 3_600_000)
    vi.advanceTimersByTime(5000)
    const second = await call('workshop.getAllItems')
    expect(second).not.toBe(first)
    expect(await call('workshop.getAllItems')).toBe(second)
  })

  it.each([
    ['', 4, 0],
    [', also when looking for the Steam process takes a while', 16, 600]
  ])('stays connected while a deleted upload is waited for%s', async (_when, goneAfter, lookupMs) => {
    flatpak.on = true
    const first = await call('workshop.getUserItems')
    flatpak.lookForSteam = () => { vi.advanceTimersByTime(lookupMs) }
    let looks = 0
    const deleted = await deleteUpload('8', {
      accountId: () => Promise.resolve(7),
      published: () => {
        // the file sizes come from the web after Steam's answer
        vi.advanceTimersByTime(700)
        return Promise.resolve({ items: [{ publishedFileId: '8' } as WorkshopItem], totalResults: 1 })
      },
      deleteRaw: async () => { await call('deleteItemRaw') },
      exists: async () => {
        await call('workshop.getItem')
        return ++looks < goneAfter
      },
      sleep: (ms) => Promise.resolve(void vi.advanceTimersByTime(ms))
    })
    expect(deleted).toEqual({ ok: true })
    expect(looks).toBe(goneAfter)
    expect(hosts.at(-1)).toBe(first)
  })

  it('keeps the connection outside the Flatpak', async () => {
    const host = await call('workshop.getAllItems')
    vi.advanceTimersByTime(60_000)
    expect(await call('workshop.getAllItems')).toBe(host)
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
    const done = steam.steamRequest('uploadItem', [1n, {}, 431960], onProgress)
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

  it('survives another call that never answers, and the host goes once the upload is through', async () => {
    const { host, id, done } = await startUpload(() => {})
    const hung = steam.getLocalAccountId().then(() => new Error('answered'), (err: Error) => err)
    await untilRequest(host, 'localplayer.getSteamId')
    for (let i = 0; i < 2; i++) {
      await vi.advanceTimersByTimeAsync(40_000)
      host.report(id, { status: 3, progress: 1n, total: 5n })
    }
    expect((await hung).message).toMatch(/timed out/)
    expect(host.kill).not.toHaveBeenCalled()
    host.answer(id, { itemId: 9n, needsToAcceptAgreement: false })
    await done
    expect(host.kill).toHaveBeenCalledTimes(1)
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

describe('subscription changes', () => {
  beforeEach(() => { steam.bindSteamToWindow(window) })

  it('are reported to the window after Steam took them, and not when it refused', async () => {
    const sent = vi.fn<(channel: string, change: unknown) => void>()
    setMainWindow({ isDestroyed: () => false, webContents: { send: sent } } as never)
    const call = async (change: Promise<void>, method: string, answer: (host: FakeHost, id: number) => void) => {
      await vi.waitFor(() => { expect(hosts.at(-1)?.requests.length).toBeGreaterThan(0) })
      const host = hosts.at(-1)!
      const init = host.requests.find((r) => r.method === 'init')!
      if (!host.answered.has(init.id)) {
        host.answered.add(init.id)
        host.answer(init.id, null)
      }
      const request = await untilRequest(host, method)
      host.requests.splice(host.requests.findIndex((r) => r.id === request.id), 1)
      expect(sent).not.toHaveBeenCalled()
      answer(host, request.id)
      await change.catch(() => undefined)
      const reported = sent.mock.calls.slice()
      sent.mockClear()
      return reported
    }
    const channel = 'event:subscription-changed'
    const accept = (host: FakeHost, id: number) => { host.answer(id, null) }
    const refuse = (host: FakeHost, id: number) => { host.emit('message', encodeBigInts({ id, error: 'no' })) }
    expect(await call(steam.subscribeToItem(7n), 'workshop.subscribe', accept)).toEqual([[channel, { id: '7', subscribed: true }]])
    expect(await call(steam.unsubscribeFromItem(7n), 'workshop.unsubscribe', accept)).toEqual([[channel, { id: '7', subscribed: false }]])
    expect(await call(steam.unsubscribeFromItem(7n), 'workshop.unsubscribe', refuse)).toEqual([])
    setMainWindow(null)
    blocked.on = true
    steam.applySteamBlock()
    blocked.on = false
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

describe('blocked in the settings', () => {
  afterEach(() => { blocked.on = false })

  it('ends the connection and refuses every call', async () => {
    steam.bindSteamToWindow(window)
    const call = steam.steamCall('anything')
    const host = hosts.at(-1)!
    const failure = call.catch((err: Error) => err.message)
    blocked.on = true
    steam.applySteamBlock()
    expect(host.kill).toHaveBeenCalled()
    expect(await failure).toContain('exited')

    const before = hosts.length
    expect(steam.isSteamRunning()).toBe(false)
    await expect(steam.steamCall('anything')).rejects.toThrow('steam.blocked')
    expect(hosts).toHaveLength(before)
  })
})
