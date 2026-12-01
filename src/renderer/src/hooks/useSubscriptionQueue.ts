import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { DownloadProgressEvent } from '@shared/types'
import { markWorkshopSubscribed } from './useWallpaperActions'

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

// Subscribing on Steam and downloading the item locally are separate concerns:
// a full disk (or any other download failure) shouldn't stop someone from
// being subscribed. So there are two independent queues. Subscribing is a
// quick Steam API call and races ahead for every selected item; downloads are
// drained one at a time in their own queue (concurrent downloads is what made
// "subscribe 4+ items" unreliable), decoupled from how fast items get
// subscribed. A 'download-error' still leaves the item subscribed - only
// 'subscribe-error' means the item never actually got subscribed.
const SETTLE_TIMEOUT_MS = 90_000

type Outcome = 'completed' | 'error'

interface Waiter {
  onProgress: (percentage: number) => void
  resolve: (outcome: Outcome) => void
}

// resolves when the item's download ends or nothing has been heard for the timeout. An item that waits for its turn in the
// download queue may already have finished: the hook's listener keeps that outcome in `ended`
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
    const timer = setTimeout(() => { resolveWith('error') }, SETTLE_TIMEOUT_MS)
    waiters.set(id, { onProgress, resolve: resolveWith })
  })
}

// where the item stands after the subscribe call; only 'download-queued' still has a download to wait for
async function subscribeItem(id: string, queryClient: QueryClient): Promise<SubscribeState> {
  let result: { locked: boolean; installed: boolean }
  try {
    result = await window.electronAPI.steam.subscribe(id)
  } catch {
    return 'subscribe-error'
  }
  markWorkshopSubscribed(queryClient, [id], true)
  if (result.installed) return 'done'
  return result.locked ? 'download-error' : 'download-queued'
}

// one worker per queue: a second call while it runs only adds to the queue
async function drain(running: RefObject<boolean>, queue: RefObject<string[]>, work: (id: string) => Promise<void>): Promise<void> {
  if (running.current) return
  running.current = true
  try {
    while (queue.current.length > 0) await work(queue.current.shift()!)
  } finally {
    running.current = false
  }
}

export function useSubscriptionQueue(onSettled?: () => void) {
  const queryClient = useQueryClient()
  const [entries, setEntries] = useState<Map<string, SubscribeEntry>>(new Map())
  const subscribeQueueRef = useRef<string[]>([])
  const downloadQueueRef = useRef<string[]>([])
  const activeRef = useRef<Set<string>>(new Set())
  const subscribingRef = useRef(false)
  const downloadingRef = useRef(false)
  const waitersRef = useRef<Map<string, Waiter>>(new Map())
  const endedRef = useRef<Map<string, Outcome>>(new Map())

  // main sends an item's final status once: it goes to the item's waiter, or is kept when the item still waits for its turn
  useEffect(
    () =>
      window.electronAPI.on.downloadProgress((progress: DownloadProgressEvent) => {
        const waiter = waitersRef.current.get(progress.itemId)
        if (progress.status === 'downloading') waiter?.onProgress(progress.percentage)
        else if (waiter) waiter.resolve(progress.status)
        else if (activeRef.current.has(progress.itemId)) endedRef.current.set(progress.itemId, progress.status)
      }),
    []
  )

  const forget = useCallback((id: string) => {
    activeRef.current.delete(id)
    endedRef.current.delete(id)
  }, [])

  const setEntry = useCallback((id: string, entry: SubscribeEntry | null) => {
    setEntries((prev) => {
      const next = new Map(prev)
      if (entry === null) next.delete(id)
      else next.set(id, entry)
      return next
    })
  }, [])

  // the item is out of the queues, whatever state it ended in
  const finishItem = useCallback(
    (id: string) => {
      forget(id)
      onSettled?.()
    },
    [forget, onSettled]
  )

  const processDownloadQueue = useCallback(
    () =>
      drain(downloadingRef, downloadQueueRef, async (id) => {
        setEntry(id, { state: 'downloading', percentage: 0 })
        const result = await waitForSettled(id, waitersRef.current, endedRef.current, (percentage) => { setEntry(id, { state: 'downloading', percentage }) })
        setEntry(id, result === 'completed' ? { state: 'done' } : { state: 'download-error' })
        finishItem(id)
      }),
    [setEntry, finishItem]
  )

  const processSubscribeQueue = useCallback(
    () =>
      drain(subscribingRef, subscribeQueueRef, async (id) => {
        setEntry(id, { state: 'subscribing' })
        const state = await subscribeItem(id, queryClient)
        setEntry(id, { state })
        if (state === 'download-queued') {
          downloadQueueRef.current.push(id)
          void processDownloadQueue()
        } else {
          finishItem(id)
        }
      }),
    [setEntry, processDownloadQueue, finishItem, queryClient]
  )

  const enqueue = useCallback(
    (ids: string[]) => {
      let added = false
      for (const id of ids) {
        if (activeRef.current.has(id)) continue
        activeRef.current.add(id)
        endedRef.current.delete(id)
        subscribeQueueRef.current.push(id)
        setEntry(id, { state: 'queued' })
        added = true
      }
      if (added) void processSubscribeQueue()
    },
    [processSubscribeQueue, setEntry]
  )

  const clear = useCallback(
    (ids: string[]) => {
      for (const id of ids) {
        forget(id)
        subscribeQueueRef.current = subscribeQueueRef.current.filter((q) => q !== id)
        downloadQueueRef.current = downloadQueueRef.current.filter((q) => q !== id)
        setEntry(id, null)
      }
    },
    [forget, setEntry]
  )

  return { entries, enqueue, clear }
}
