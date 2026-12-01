import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { setTreeWritable } from '../utils/workshopLock'

let tmp = ''
let markedPath = ''
let enabled = true
let steamUp = true
let subscribed: string[] = []
let stashGate: Promise<void> = Promise.resolve()
const titles = new Map<string, string>([['111', 'Rain']])
const sent: { channel: string; payload: unknown }[] = []

vi.mock('./config.service', () => ({
  getWorkshopLockEnabled: () => enabled,
  setWorkshopLockEnabled: (on: boolean) => { enabled = on },
  getWorkshopLockedPath: () => markedPath,
  setWorkshopLockedPath: (folder: string) => { markedPath = folder },
  getSteamIdentity: () => 'wallpaper-engine'
}))
vi.mock('./steam.service', () => ({
  isSteamRunning: () => steamUp,
  getSubscribedItems: async () => subscribed
}))
vi.mock('./library.service', () => ({ getWallpaper: (id: string) => (titles.has(id) ? { title: titles.get(id) } : null) }))
vi.mock('./workshop-verify.service', () => ({ restoreRepairStashes: () => stashGate }))
vi.mock('../utils/paths', () => ({ getWorkshopPath: () => tmp }))
vi.mock('../i18n', () => ({ t: (key: string, params?: Record<string, string>) => `${key} ${JSON.stringify(params ?? {})}` }))

const service = await import('./workshop-lock.service')
const { setMainWindow } = await import('../utils/notifyWindow')
const { isWorkshopLocked, isInLockedWorkshop } = await import('../utils/workshopLockState')

const win = {
  isDestroyed: () => false,
  webContents: { send: (channel: string, payload: unknown) => sent.push({ channel, payload }) }
} as never

function addItem(id: string): void {
  fs.mkdirSync(path.join(tmp, id), { recursive: true })
  fs.writeFileSync(path.join(tmp, id, 'project.json'), '{}')
}

let itemWork = false
const handlers = {
  subscribe: vi.fn<(id: string, subscribed: () => Promise<string[]>) => Promise<void>>(async () => {}),
  unsubscribe: vi.fn<(id: string, subscribed: () => Promise<string[]>) => Promise<boolean | void>>(async () => {}),
  rescan: vi.fn<() => Promise<unknown>>(async () => {}),
  itemWorkRunning: () => itemWork
}

beforeEach(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'workshop-lock-svc-'))
  enabled = true
  markedPath = ''
  steamUp = true
  subscribed = []
  stashGate = Promise.resolve()
  sent.length = 0
  handlers.subscribe.mockClear()
  handlers.unsubscribe.mockReset()
  handlers.rescan.mockClear()
  itemWork = false
  service.setResumeHandlers(handlers)
  setMainWindow(win)
  await service.initWorkshopLock()
})

afterEach(async () => {
  for (let i = 0; i < 3; i++) await service.retryUnfinished()
  await service.unlockWorkshop()
  await setTreeWritable(tmp, true)
  fs.rmSync(tmp, { recursive: true, force: true })
})

describe.skipIf(process.getuid?.() === 0)('workshop lock service', () => {
  it('locks the folder at start when the option is on', async () => {
    expect(isWorkshopLocked()).toBe(true)
    expect(service.getWorkshopLockState()).toMatchObject({ enabled: true, locked: true, busy: false, error: null })
    expect(() => fs.mkdirSync(path.join(tmp, '999'))).toThrow(/EACCES/)
  })

  it('leaves nothing locked at start when the folder is missing', async () => {
    await service.unlockWorkshop()
    fs.rmSync(tmp, { recursive: true })
    await service.initWorkshopLock()
    expect(isWorkshopLocked()).toBe(false)
    expect(service.getWorkshopLockState().error).toContain('workshopLock.missingFolder')
    fs.mkdirSync(tmp)
  })

  it('does nothing at start when the option is off', async () => {
    await service.unlockWorkshop()
    enabled = false
    await service.initWorkshopLock()
    expect(isWorkshopLocked()).toBe(false)
    fs.mkdirSync(path.join(tmp, '999'))
  })

  it('unlocks a folder an earlier session left locked when the option is off now', async () => {
    expect(isWorkshopLocked()).toBe(true)
    enabled = false
    await service.initWorkshopLock()
    expect(isWorkshopLocked()).toBe(false)
    fs.mkdirSync(path.join(tmp, '999'))
  })

  it('leaves a folder alone that the user made read-only themselves', async () => {
    await service.unlockWorkshop()
    expect(markedPath).toBe('')
    fs.chmodSync(tmp, 0o555)
    enabled = false
    await service.initWorkshopLock()
    expect(fs.statSync(tmp).mode & 0o200).toBe(0)
    fs.chmodSync(tmp, 0o755)
  })

  it('does not walk the tree again at start when the earlier lock went through it, a lock request does', async () => {
    await service.unlockWorkshop()
    addItem('7')
    await service.lockWorkshop()
    const file = path.join(tmp, '7', 'project.json')
    fs.chmodSync(file, 0o644)

    await service.initWorkshopLock()
    expect(fs.statSync(file).mode & 0o200).toBe(0o200)
    expect(service.getWorkshopLockState()).toMatchObject({ locked: true, error: null })

    await service.lockWorkshop()
    expect(fs.statSync(file).mode & 0o200).toBe(0)
  })

  it('unlocks and locks again, telling the window each time', async () => {
    await service.unlockWorkshop()
    expect(isWorkshopLocked()).toBe(false)
    fs.mkdirSync(path.join(tmp, '999'))
    await service.lockWorkshop()
    expect(isWorkshopLocked()).toBe(true)
    expect(sent.some((m) => m.channel === 'event:workshop-lock')).toBe(true)
  })

  it('turning the option off unlocks, turning it on locks', async () => {
    expect((await service.setLockEnabled(false)).locked).toBe(false)
    expect(enabled).toBe(false)
    expect((await service.setLockEnabled(true)).locked).toBe(true)
  })

  it('sends one update for a batch of blocked items', async () => {
    sent.length = 0
    for (let i = 0; i < 50; i++) service.reportBlocked('subscribe', String(5000 + i))
    expect(sent).toHaveLength(0)
    await new Promise((resolve) => setTimeout(resolve, 200))
    const updates = sent.filter((m) => m.channel === 'event:workshop-lock')
    expect(updates).toHaveLength(1)
    expect((updates[0].payload as { pending: unknown[] }).pending.length).toBeGreaterThanOrEqual(50)
  })

  it('reports an unsubscribe with the library title and replaces the same one', () => {
    service.reportBlocked('unsubscribe', '111')
    service.reportBlocked('unsubscribe', '111')
    service.reportBlocked('subscribe', '222')
    expect(service.getWorkshopLockState().pending).toEqual([
      { id: 'unsubscribe:111', kind: 'unsubscribe', itemId: '111', title: 'Rain', origin: 'app' },
      { id: 'subscribe:222', kind: 'subscribe', itemId: '222', title: '#222', origin: 'app' }
    ])
  })

  it('drops a waiting change that no longer applies', () => {
    service.reportBlocked('subscribe', '222')
    service.reportBlocked('subscribe', '333')
    service.dropBlocked('subscribe', '222')
    service.dropBlocked('subscribe', '444')
    expect(service.getWorkshopLockState().pending.map((p) => p.itemId)).toEqual(['333'])
  })

  it('does not lock at start when the option was turned off while the stashes were settled', async () => {
    await service.unlockWorkshop()
    enabled = true
    const starting = service.initWorkshopLock()
    await service.setLockEnabled(false)
    await starting
    expect(isWorkshopLocked()).toBe(false)
    expect(() => fs.mkdirSync(path.join(tmp, '999'))).not.toThrow()
  })

  it('ignores reports while unlocked', async () => {
    await service.unlockWorkshop()
    service.reportBlocked('subscribe', '222')
    expect(service.getWorkshopLockState().pending).toEqual([])
  })

  it('dismissing keeps the folder locked and hides the entries', () => {
    service.reportBlocked('subscribe', '222')
    service.reportBlocked('subscribe', '333')
    expect(service.dismissPending('subscribe:222').pending.map((p) => p.itemId)).toEqual(['333'])
    expect(service.dismissPending().pending).toEqual([])
    expect(isWorkshopLocked()).toBe(true)
    expect(handlers.subscribe).not.toHaveBeenCalled()
  })

  it('unlocking carries out what was waiting', async () => {
    service.reportBlocked('subscribe', '222')
    service.reportBlocked('unsubscribe', '111')
    service.reportBlocked('unsubscribe', '333', 'steam')
    service.reportBlocked('repair', '444')
    const state = await service.unlockWorkshop()

    expect(state.pending).toEqual([])
    expect(handlers.subscribe).toHaveBeenCalledWith('222', expect.any(Function))
    expect(handlers.unsubscribe).toHaveBeenCalledTimes(1)
    expect(handlers.unsubscribe).toHaveBeenCalledWith('111', expect.any(Function), false)
  })

  it('fetches Steam\'s subscription list once however many items are waiting', async () => {
    let fetched = 0
    handlers.subscribe.mockImplementation(async (_id, subscribedItems) => { await subscribedItems() })
    handlers.unsubscribe.mockImplementation(async (_id, subscribedItems) => { await subscribedItems() })
    subscribed = ['111']
    const listed = vi.spyOn(await import('./steam.service'), 'getSubscribedItems').mockImplementation(async () => { fetched++; return subscribed })
    service.reportBlocked('subscribe', '222')
    service.reportBlocked('subscribe', '333')
    service.reportBlocked('unsubscribe', '111')
    service.reportBlocked('unsubscribe', '444')
    await service.unlockWorkshop()
    listed.mockRestore()
    expect(handlers.subscribe).toHaveBeenCalledTimes(2)
    expect(handlers.unsubscribe).toHaveBeenCalledTimes(2)
    expect(fetched).toBe(1)
  })

  it('unlocks a folder locked in an earlier session that was missing when this one started', async () => {
    await service.unlockWorkshop()
    addItem('111')
    await setTreeWritable(tmp, false)
    expect(() => fs.mkdirSync(path.join(tmp, '999'))).toThrow(/EACCES/)
    expect(isWorkshopLocked()).toBe(false)

    await service.setLockEnabled(false)
    fs.mkdirSync(path.join(tmp, '999'))
    expect(service.getWorkshopLockState().error).toBeNull()
  })

  it('still carries out what was dismissed once the folder is unlocked', async () => {
    service.reportBlocked('subscribe', '222')
    service.reportBlocked('unsubscribe', '111')
    service.dismissPending()
    expect(service.getWorkshopLockState().pending).toEqual([])
    await service.unlockWorkshop()
    expect(handlers.subscribe).toHaveBeenCalledWith('222', expect.any(Function))
    expect(handlers.unsubscribe).toHaveBeenCalledWith('111', expect.any(Function), false)
  })

  it('shows a dismissed entry again when the same change happens again', () => {
    service.reportBlocked('subscribe', '222')
    service.dismissPending()
    service.reportBlocked('subscribe', '222')
    expect(service.getWorkshopLockState().pending.map((p) => p.id)).toEqual(['subscribe:222'])
  })

  it('lets the opposite change cancel the waiting one', async () => {
    service.reportBlocked('unsubscribe', '111')
    service.reportBlocked('subscribe', '111')
    expect(service.getWorkshopLockState().pending.map((p) => p.id)).toEqual(['subscribe:111'])
    service.reportBlocked('unsubscribe', '111')
    expect(service.getWorkshopLockState().pending.map((p) => p.id)).toEqual(['unsubscribe:111'])
    await service.unlockWorkshop()
    expect(handlers.subscribe).not.toHaveBeenCalled()
    expect(handlers.unsubscribe).toHaveBeenCalledTimes(1)
  })

  it('scans the library once however many backed-up items were unsubscribed', async () => {
    handlers.unsubscribe.mockResolvedValue(true)
    service.reportBlocked('unsubscribe', '111')
    service.reportBlocked('unsubscribe', '222')
    service.reportBlocked('unsubscribe', '333')
    await service.unlockWorkshop()
    expect(handlers.unsubscribe).toHaveBeenCalledTimes(3)
    expect(handlers.rescan).toHaveBeenCalledTimes(1)
  })

  it('keeps the app out of the folder until the last file is writable again', async () => {
    await service.unlockWorkshop()
    for (let i = 0; i < 40; i++) addItem(String(1000 + i))
    await service.lockWorkshop()
    const seen: boolean[] = []
    const unlocking = service.unlockWorkshop()
    seen.push(isWorkshopLocked())
    await unlocking
    expect(seen).toEqual([true])
    expect(isWorkshopLocked()).toBe(false)
  })

  it('guards the new folder from the start when the workshop path changes while locked', async () => {
    await service.unlockWorkshop()
    for (let i = 0; i < 40; i++) addItem(String(1000 + i))
    await service.lockWorkshop()
    const oldRoot = tmp
    const newRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'workshop-lock-svc-'))
    tmp = newRoot
    try {
      const switching = service.lockWorkshop()
      for (let i = 0; i < 5; i++) await Promise.resolve()
      expect(isInLockedWorkshop(path.join(oldRoot, '1000'))).toBe(true)
      expect(isInLockedWorkshop(path.join(newRoot, '2000'))).toBe(true)
      await switching
      expect(isInLockedWorkshop(path.join(oldRoot, '1000'))).toBe(false)
      expect(isInLockedWorkshop(path.join(newRoot, '2000'))).toBe(true)
    } finally {
      await service.unlockWorkshop()
      await setTreeWritable(oldRoot, true)
      await setTreeWritable(newRoot, true)
      fs.rmSync(oldRoot, { recursive: true, force: true })
      fs.rmSync(newRoot, { recursive: true, force: true })
    }
  })

  it('does not lock while a repair or download is running', async () => {
    await service.setLockEnabled(false)
    itemWork = true
    const state = await service.setLockEnabled(true)
    expect(state.locked).toBe(false)
    expect(state.error).toContain('workshopLock.busy')
    expect(enabled).toBe(false)
    expect((await service.requestLock()).locked).toBe(false)
    itemWork = false
    expect((await service.requestLock()).locked).toBe(true)
  })

  it('keeps the busy notice for its full time after the latest refusal', async () => {
    vi.useFakeTimers()
    try {
      await service.setLockEnabled(false)
      itemWork = true
      await service.setLockEnabled(true)
      await vi.advanceTimersByTimeAsync(6000)
      await service.setLockEnabled(true)
      await vi.advanceTimersByTimeAsync(6000)
      expect(service.getWorkshopLockState().error).toContain('workshopLock.busy')
      await vi.advanceTimersByTimeAsync(5000)
      expect(service.getWorkshopLockState().error).toBeNull()
    } finally {
      vi.useRealTimers()
      itemWork = false
    }
  })

  it('carries out what was reported while the lock was being set up when the lock does not happen', async () => {
    await service.unlockWorkshop()
    addItem('111')
    fs.writeFileSync(path.join(tmp, 'notes.txt'), 'x')
    let release!: () => void
    stashGate = new Promise<void>((resolve) => { release = resolve })
    const starting = service.initWorkshopLock()
    service.reportBlocked('unsubscribe', '111')
    release()
    await starting
    expect(isWorkshopLocked()).toBe(false)
    expect(handlers.unsubscribe).toHaveBeenCalledWith('111', expect.any(Function), false)
    expect(service.getWorkshopLockState().pending).toEqual([])
  })

  it('drops an old lock error when the option is turned off', async () => {
    await service.unlockWorkshop()
    fs.rmSync(tmp, { recursive: true })
    expect((await service.lockWorkshop()).error).toContain('workshopLock.missingFolder')
    fs.mkdirSync(tmp)
    const state = await service.setLockEnabled(false)
    expect(state.enabled).toBe(false)
    expect(state.error).toBeNull()
  })

  it('does not lock a folder that holds more than item folders', async () => {
    await service.unlockWorkshop()
    addItem('111')
    fs.mkdirSync(path.join(tmp, 'Documents'))
    const state = await service.lockWorkshop()
    expect(state.locked).toBe(false)
    expect(state.error).toContain('workshopLock.notWorkshop')
    expect(state.error).toContain('Documents')
    expect(isWorkshopLocked()).toBe(false)
    fs.writeFileSync(path.join(tmp, 'Documents', 'note.txt'), 'still writable')
    fs.writeFileSync(path.join(tmp, '111', 'extra.txt'), 'still writable')
  })

  it('does not lock a folder it cannot list', async () => {
    await service.unlockWorkshop()
    addItem('111')
    fs.chmodSync(tmp, 0o300)
    try {
      const state = await service.lockWorkshop()
      expect(state.locked).toBe(false)
      expect(state.error).toContain('workshopLock.failed')
    } finally {
      fs.chmodSync(tmp, 0o700)
    }
  })

  it('locks a folder with item folders, repair stashes and nothing else', async () => {
    await service.unlockWorkshop()
    addItem('111')
    fs.mkdirSync(path.join(tmp, '.reverify-222'))
    expect((await service.lockWorkshop()).locked).toBe(true)
  })

  it('keeps unlocking when a waiting change fails', async () => {
    handlers.subscribe.mockRejectedValueOnce(new Error('Steam is gone'))
    service.reportBlocked('subscribe', '222')
    service.reportBlocked('subscribe', '333')
    await service.unlockWorkshop()
    expect(handlers.subscribe).toHaveBeenCalledTimes(2)
  })

  describe('what failed at the unlock', () => {
    it('is tried again on a later tick', async () => {
      handlers.subscribe.mockRejectedValueOnce(new Error('Steam is gone'))
      service.reportBlocked('subscribe', '222')
      service.reportBlocked('subscribe', '333')
      await service.unlockWorkshop()
      expect(handlers.subscribe.mock.calls.map((c) => c[0])).toEqual(['222', '333'])

      await service.retryUnfinished()
      expect(handlers.subscribe.mock.calls.map((c) => c[0])).toEqual(['222', '333', '222'])
      await service.retryUnfinished()
      expect(handlers.subscribe).toHaveBeenCalledTimes(3)
    })

    it('waits for Steam and for the folder to be unlocked', async () => {
      handlers.subscribe.mockRejectedValueOnce(new Error('Steam is gone'))
      service.reportBlocked('subscribe', '222')
      await service.unlockWorkshop()

      steamUp = false
      await service.retryUnfinished()
      expect(handlers.subscribe).toHaveBeenCalledTimes(1)

      steamUp = true
      await service.lockWorkshop()
      await service.retryUnfinished()
      expect(handlers.subscribe).toHaveBeenCalledTimes(1)

      await service.unlockWorkshop()
      await service.retryUnfinished()
      expect(handlers.subscribe).toHaveBeenCalledTimes(2)
    })

    it('is given up after three tries', async () => {
      handlers.subscribe.mockRejectedValue(new Error('still gone'))
      service.reportBlocked('subscribe', '222')
      await service.unlockWorkshop()
      await service.retryUnfinished()
      await service.retryUnfinished()
      await service.retryUnfinished()
      expect(handlers.subscribe).toHaveBeenCalledTimes(3)
      handlers.subscribe.mockReset()
    })

    it('retries an app-side unsubscribe too', async () => {
      handlers.unsubscribe.mockRejectedValueOnce(new Error('EBUSY'))
      service.reportBlocked('unsubscribe', '111')
      await service.unlockWorkshop()
      await service.retryUnfinished()
      expect(handlers.unsubscribe).toHaveBeenCalledTimes(2)
    })
  })

  it('reports a missing folder instead of locking', async () => {
    await service.unlockWorkshop()
    fs.rmSync(tmp, { recursive: true })
    const state = await service.lockWorkshop()
    expect(state.locked).toBe(false)
    expect(state.error).toContain('workshopLock.missingFolder')
    expect(isWorkshopLocked()).toBe(false)
    fs.mkdirSync(tmp)
  })

  it('is unlocked in the service too when the locked folder disappears', async () => {
    await service.lockWorkshop()
    expect(service.getWorkshopLockState().locked).toBe(true)
    fs.chmodSync(tmp, 0o755)
    fs.rmSync(tmp, { recursive: true })
    const state = await service.lockWorkshop()
    expect(state.locked).toBe(false)
    expect(state.error).toContain('workshopLock.missingFolder')
    expect(isWorkshopLocked()).toBe(false)
    fs.mkdirSync(tmp)
  })

  describe('changes made in Steam', () => {
    beforeEach(async () => {
      await service.unlockWorkshop()
      addItem('111')
      addItem('222')
      subscribed = ['111', '222']
      await service.lockWorkshop()
      await service.checkSteamChanges()
    })

    it('does not announce what was already so when the baseline was taken', async () => {
      await service.checkSteamChanges()
      expect(service.getWorkshopLockState().pending).toEqual([])
    })

    it('notices a subscription whose folder never arrived', async () => {
      subscribed = ['111', '222', '333']
      await service.checkSteamChanges()
      expect(service.getWorkshopLockState().pending).toMatchObject([{ kind: 'subscribe', itemId: '333', origin: 'steam' }])
    })

    it('notices a folder that is no longer subscribed, once', async () => {
      subscribed = ['111']
      await service.checkSteamChanges()
      await service.checkSteamChanges()
      expect(service.getWorkshopLockState().pending).toMatchObject([{ kind: 'unsubscribe', itemId: '222', origin: 'steam' }])
    })

    it('forgets a Steam change that was undone in Steam', async () => {
      subscribed = ['111']
      await service.checkSteamChanges()
      expect(service.getWorkshopLockState().pending).toHaveLength(1)
      subscribed = ['111', '222']
      await service.checkSteamChanges()
      expect(service.getWorkshopLockState().pending).toEqual([])
    })

    it('keeps an app-side change when Steam looks the same again', async () => {
      service.reportBlocked('subscribe', '333')
      subscribed = ['111', '222']
      await service.checkSteamChanges()
      expect(service.getWorkshopLockState().pending).toMatchObject([{ kind: 'subscribe', itemId: '333', origin: 'app' }])
    })

    it('does not turn an app-side change into a Steam one when Steam shows it later', () => {
      service.reportBlocked('unsubscribe', '222')
      service.reportBlocked('unsubscribe', '222', 'steam')
      expect(service.getWorkshopLockState().pending).toMatchObject([{ kind: 'unsubscribe', itemId: '222', origin: 'app' }])
    })

    it('does not bring a dismissed one back', async () => {
      subscribed = ['111']
      await service.checkSteamChanges()
      service.dismissPending()
      await service.checkSteamChanges()
      expect(service.getWorkshopLockState().pending).toEqual([])
    })

    it('does not announce an app-side change a second time after it was dismissed', async () => {
      subscribed = ['111', '222', '333']
      service.reportBlocked('subscribe', '333')
      service.dismissPending()
      await service.checkSteamChanges()
      expect(service.getWorkshopLockState().pending).toEqual([])
    })

    it('reads an empty answer or a stopped Steam as no news', async () => {
      subscribed = []
      await service.checkSteamChanges()
      steamUp = false
      subscribed = ['111']
      await service.checkSteamChanges()
      expect(service.getWorkshopLockState().pending).toEqual([])
    })
  })
})
