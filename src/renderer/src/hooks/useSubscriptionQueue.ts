import { useEffect } from 'react'
import type { DownloadProgressEvent, SubscriptionChange } from '@shared/types'
import { createStore } from './externalStore'

export type SubscribeState =
  | 'queued'
  | 'subscribing'
  | 'subscribe-error'
  | 'download-queued'
  | 'downloading'
  | 'done'
  | 'download-error'

const SUBSCRIBED_STATES = new Set<SubscribeState>(['download-queued', 'downloading', 'done', 'download-error'])

// the subscribe call went through, whatever happened to the download after it
export function isSubscribedState(state: SubscribeState | undefined): boolean {
  return !!state && SUBSCRIBED_STATES.has(state)
}

export interface SubscribeEntry {
  state: SubscribeState
  percentage?: number
}

const SETTLE_TIMEOUT_MS = 90_000

type Outcome = 'completed' | 'error' | 'cancelled'

interface Waiter {
  onProgress: (percentage: number) => void
  resolve: (outcome: Outcome) => void
}

// resolves when the item's download ends or nothing has been heard for the timeout. An item that waits for its turn in the
// download queue may already have finished: the queue's listener keeps that outcome in `ended`
function waitForSettled(id: string, waiters: Map<string, Waiter>, ended: Map<string, Outcome>, onProgress: (percentage: number) => void): Promise<Outcome> {
  const early = ended.get(id)
  if (early) {
    ended.delete(id)
    return Promise.resolve(early)
  }
  return new Promise((resolve) => {
    const resolveWith = (outcome: Outcome) => {
      clearTimeout(timer)
      waiters.delete(id)
      resolve(outcome)
    }
    const giveUp = () => { resolveWith('error') }
    let timer = setTimeout(giveUp, SETTLE_TIMEOUT_MS)
    waiters.set(id, {
      onProgress: (percentage) => {
        clearTimeout(timer)
        timer = setTimeout(giveUp, SETTLE_TIMEOUT_MS)
        onProgress(percentage)
      },
      resolve: resolveWith
    })
  })
}

// where the item stands after the subscribe call; only 'download-queued' still has a download to wait for
async function subscribeItem(id: string): Promise<SubscribeState> {
  let result: { locked: boolean; installed: boolean }
  try {
    result = await window.electronAPI.steam.subscribe(id)
  } catch {
    return 'subscribe-error'
  }
  if (result.installed) return 'done'
  return result.locked ? 'download-error' : 'download-queued'
}

interface Queue {
  running: boolean
  ids: string[]
}

// one worker per queue: a second call while it runs only adds to the queue
async function drain(queue: Queue, work: (id: string) => Promise<void>): Promise<void> {
  if (queue.running) return
  queue.running = true
  try {
    while (queue.ids.length > 0) await work(queue.ids.shift()!)
  } finally {
    queue.running = false
  }
}

// two queues: a failed download (full disk) must not keep an item from being subscribed. Subscribing is quick and runs
// ahead, downloads go one at a time, several at once were unreliable
export function createSubscriptionQueue() {
  const store = createStore<{ entries: ReadonlyMap<string, SubscribeEntry> }>({ entries: new Map() })
  const subscribing: Queue = { running: false, ids: [] }
  const downloading: Queue = { running: false, ids: [] }
  const active = new Map<string, symbol>()
  const waiters = new Map<string, Waiter>()
  const ended = new Map<string, Outcome>()
  let listening = false
  let settled: (() => void) | undefined

  function setEntries(ids: Iterable<string>, entry: SubscribeEntry | null) {
    const entries = new Map(store.get().entries)
    for (const id of ids) {
      if (entry === null) entries.delete(id)
      else entries.set(id, entry)
    }
    store.update({ entries })
  }
  const setEntry = (id: string, entry: SubscribeEntry) => { setEntries([id], entry) }

  function forget(id: string) {
    active.delete(id)
    ended.delete(id)
  }

  function finishItem(id: string) {
    forget(id)
    settled?.()
  }

  // main sends an item's final status once: it goes to the item's waiter, or is kept when the item still waits for its turn
  function onProgress(progress: DownloadProgressEvent) {
    const id = progress.itemId
    const waiter = waiters.get(id)
    if (progress.status === 'downloading') waiter?.onProgress(progress.percentage)
    else if (waiter) waiter.resolve(progress.status)
    else if (active.has(id)) ended.set(id, progress.status)
    // downloaded after all, from another view
    else if (progress.status === 'completed' && store.get().entries.get(id)?.state === 'download-error') setEntry(id, { state: 'done' })
  }

  // an unsubscribe from another view; before the subscribe call is through it belongs to an earlier subscription
  function onSubscription({ id, subscribed }: SubscriptionChange) {
    if (!subscribed && isSubscribedState(store.get().entries.get(id)?.state)) clear([id])
  }

  function listen() {
    if (listening) return
    listening = true
    window.electronAPI.on.downloadProgress(onProgress)
    window.electronAPI.on.subscriptionChanged(onSubscription)
  }

  const processDownloads = () =>
    drain(downloading, async (id) => {
      setEntry(id, { state: 'downloading', percentage: 0 })
      const outcome = await waitForSettled(id, waiters, ended, (percentage) => { setEntry(id, { state: 'downloading', percentage }) })
      if (outcome === 'cancelled') return
      setEntry(id, outcome === 'completed' ? { state: 'done' } : { state: 'download-error' })
      finishItem(id)
    })

  const processSubscribes = () =>
    drain(subscribing, async (id) => {
      const turn = active.get(id)
      setEntry(id, { state: 'subscribing' })
      const state = await subscribeItem(id)
      // cleared meanwhile, and perhaps queued again
      if (active.get(id) !== turn) return
      setEntry(id, { state })
      if (state === 'download-queued') {
        downloading.ids.push(id)
        void processDownloads()
      } else {
        finishItem(id)
      }
    })

  function enqueue(ids: string[]) {
    listen()
    const added = [...new Set(ids)].filter((id) => !active.has(id))
    for (const id of added) {
      active.set(id, Symbol(id))
      ended.delete(id)
      subscribing.ids.push(id)
    }
    if (added.length === 0) return
    setEntries(added, { state: 'queued' })
    void processSubscribes()
  }

  function clear(ids: string[]) {
    for (const id of ids) {
      forget(id)
      waiters.get(id)?.resolve('cancelled')
    }
    const cleared = new Set(ids)
    for (const queue of [subscribing, downloading]) queue.ids = queue.ids.filter((id) => !cleared.has(id))
    setEntries(ids, null)
  }

  // what is done shows in the lists themselves by the time a view is opened again
  function dropDone() {
    const { entries } = store.get()
    const left = [...entries].filter(([, entry]) => entry.state !== 'done')
    if (left.length < entries.size) store.update({ entries: new Map(left) })
  }

  return function useQueue(onSettled?: () => void) {
    const { entries } = store.use()
    useEffect(() => {
      listen()
      dropDone()
    }, [])
    useEffect(() => { settled = onSettled }, [onSettled])
    return { entries, enqueue, clear }
  }
}

/** One queue for the whole window: it goes on, and keeps what failed, while another view is open */
export const useSubscriptionQueue = createSubscriptionQueue()
