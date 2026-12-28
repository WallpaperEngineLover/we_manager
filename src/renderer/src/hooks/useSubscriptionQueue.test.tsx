// @vitest-environment jsdom
import { act, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { installElectronApi, type FakeElectronApi } from '../test-utils/electronApi'
import { renderHookWithProviders } from '../test-utils/render'
import { createSubscriptionQueue, isSubscribedState } from './useSubscriptionQueue'

let fake: FakeElectronApi
let useSubscriptionQueue: ReturnType<typeof createSubscriptionQueue>

function stateOf(result: { current: ReturnType<typeof useSubscriptionQueue> }, id: string) {
  return result.current.entries.get(id)
}

describe('isSubscribedState', () => {
  it('counts every state after the subscribe call went through', () => {
    for (const s of ['download-queued', 'downloading', 'done', 'download-error'] as const) expect(isSubscribedState(s)).toBe(true)
    for (const s of ['queued', 'subscribing', 'subscribe-error', undefined] as const) expect(isSubscribedState(s)).toBe(false)
  })
})

describe('useSubscriptionQueue', () => {
  beforeEach(() => {
    useSubscriptionQueue = createSubscriptionQueue()
    fake = installElectronApi({ steam: { subscribe: { locked: false, installed: false } } })
  })

  it('subscribes, then follows the download until it completes', async () => {
    const settled = vi.fn<() => void>()
    const { result } = renderHookWithProviders(() => useSubscriptionQueue(settled))
    act(() => { result.current.enqueue(['1']) })
    await waitFor(() => { expect(stateOf(result, '1')?.state).toBe('downloading') })
    act(() => { fake.emit('downloadProgress', { itemId: '1', status: 'downloading', percentage: 40 }) })
    await waitFor(() => { expect(stateOf(result, '1')).toEqual({ state: 'downloading', percentage: 40 }) })
    act(() => { fake.emit('downloadProgress', { itemId: 'other', status: 'completed', percentage: 100 }) })
    expect(stateOf(result, '1')?.state).toBe('downloading')
    act(() => { fake.emit('downloadProgress', { itemId: '1', status: 'completed', percentage: 100 }) })
    await waitFor(() => { expect(stateOf(result, '1')?.state).toBe('done') })
    expect(settled).toHaveBeenCalledTimes(1)
  })

  it('marks a failed download', async () => {
    const { result } = renderHookWithProviders(() => useSubscriptionQueue())
    act(() => { result.current.enqueue(['1']) })
    await waitFor(() => { expect(stateOf(result, '1')?.state).toBe('downloading') })
    act(() => { fake.emit('downloadProgress', { itemId: '1', status: 'error', percentage: 0 }) })
    await waitFor(() => { expect(stateOf(result, '1')?.state).toBe('download-error') })
  })

  it('downloads one item at a time but subscribes to all of them', async () => {
    const { result } = renderHookWithProviders(() => useSubscriptionQueue())
    act(() => { result.current.enqueue(['1', '2', '3']) })
    await waitFor(() => { expect(fake.api.steam.subscribe).toHaveBeenCalledTimes(3) })
    await waitFor(() => { expect(stateOf(result, '1')?.state).toBe('downloading') })
    expect(stateOf(result, '2')?.state).toBe('download-queued')
    expect(stateOf(result, '3')?.state).toBe('download-queued')
    act(() => { fake.emit('downloadProgress', { itemId: '1', status: 'completed', percentage: 100 }) })
    await waitFor(() => { expect(stateOf(result, '2')?.state).toBe('downloading') })
  })

  it('keeps the end of a download that finishes while another item holds the download queue', async () => {
    const { result } = renderHookWithProviders(() => useSubscriptionQueue())
    act(() => { result.current.enqueue(['1', '2']) })
    await waitFor(() => { expect(stateOf(result, '1')?.state).toBe('downloading') })
    await waitFor(() => { expect(stateOf(result, '2')?.state).toBe('download-queued') })
    act(() => { fake.emit('downloadProgress', { itemId: '2', status: 'completed', percentage: 100 }) })
    act(() => { fake.emit('downloadProgress', { itemId: '1', status: 'completed', percentage: 100 }) })
    await waitFor(() => { expect(stateOf(result, '1')?.state).toBe('done') })
    await waitFor(() => { expect(stateOf(result, '2')?.state).toBe('done') })
  })

  it('does not wait for a download when the item is installed or the folder is locked', async () => {
    fake = installElectronApi({
      steam: { subscribe: (id: string) => (id === 'a' ? { locked: false, installed: true } : { locked: true, installed: false }) }
    })
    const { result } = renderHookWithProviders(() => useSubscriptionQueue())
    act(() => { result.current.enqueue(['a', 'b']) })
    await waitFor(() => { expect(stateOf(result, 'a')?.state).toBe('done') })
    await waitFor(() => { expect(stateOf(result, 'b')?.state).toBe('download-error') })
  })

  it('marks an item that could not be subscribed and lets it be tried again', async () => {
    let fails = true
    fake = installElectronApi({ steam: { subscribe: () => (fails ? Promise.reject(new Error('x')) : { locked: false, installed: true }) } })
    const { result } = renderHookWithProviders(() => useSubscriptionQueue())
    act(() => { result.current.enqueue(['1']) })
    await waitFor(() => { expect(stateOf(result, '1')?.state).toBe('subscribe-error') })
    fails = false
    act(() => { result.current.enqueue(['1']) })
    await waitFor(() => { expect(stateOf(result, '1')?.state).toBe('done') })
  })

  it('ignores an item that is already in the queue and can forget entries', async () => {
    fake = installElectronApi({ steam: { subscribe: () => new Promise(() => undefined) } })
    const { result } = renderHookWithProviders(() => useSubscriptionQueue())
    act(() => { result.current.enqueue(['1']) })
    act(() => { result.current.enqueue(['1']) })
    await waitFor(() => { expect(stateOf(result, '1')?.state).toBe('subscribing') })
    expect(fake.api.steam.subscribe).toHaveBeenCalledTimes(1)
    act(() => { result.current.clear(['1']) })
    expect(result.current.entries.has('1')).toBe(false)
  })

  it('does not bring back an item that is cleared while it subscribes or downloads', async () => {
    const { result } = renderHookWithProviders(() => useSubscriptionQueue())
    act(() => { result.current.enqueue(['1', '2']) })
    await waitFor(() => { expect(stateOf(result, '1')?.state).toBe('downloading') })
    act(() => { result.current.clear(['1']) })
    act(() => { fake.emit('downloadProgress', { itemId: '1', status: 'error', percentage: 0 }) })
    await waitFor(() => { expect(stateOf(result, '2')?.state).toBe('downloading') })
    expect(result.current.entries.has('1')).toBe(false)

    const answers: (() => void)[] = []
    fake.api.steam.subscribe.mockImplementation(() => new Promise((r) => { answers.push(() => { r({ locked: false, installed: true }) }) }))
    act(() => { result.current.enqueue(['3']) })
    await waitFor(() => { expect(stateOf(result, '3')?.state).toBe('subscribing') })
    act(() => { result.current.clear(['3']) })
    act(() => { result.current.enqueue(['3']) })
    await act(async () => { answers[0]() })
    expect(stateOf(result, '3')?.state).toBe('subscribing')
    await act(async () => { answers[1]() })
    expect(stateOf(result, '3')?.state).toBe('done')
  })

  it('goes on while its view is closed, starts nothing twice and keeps what failed', async () => {
    fake.api.steam.subscribe.mockImplementation(async (id: string) => {
      if (id === '3') throw new Error('offline')
      return { locked: false, installed: false }
    })
    const settled = vi.fn<() => void>()
    const first = renderHookWithProviders(() => useSubscriptionQueue(settled))
    act(() => { first.result.current.enqueue(['1', '2', '3', '3']) })
    first.unmount()
    await vi.waitFor(() => { expect(fake.api.steam.subscribe).toHaveBeenCalledTimes(3) })
    const { result } = renderHookWithProviders(() => useSubscriptionQueue(settled))
    act(() => { result.current.enqueue(['1', '2']) })
    act(() => { fake.emit('downloadProgress', { itemId: '1', status: 'completed', percentage: 100 }) })
    await waitFor(() => { expect(stateOf(result, '1')?.state).toBe('done') })
    expect(stateOf(result, '2')?.state).toBe('downloading')
    expect(stateOf(result, '3')?.state).toBe('subscribe-error')
    expect(fake.api.steam.subscribe).toHaveBeenCalledTimes(3)
    expect(fake.api.on.downloadProgress).toHaveBeenCalledTimes(1)
  })

  it('forgets an item unsubscribed in another view, but not one that is being subscribed again', async () => {
    const { result } = renderHookWithProviders(() => useSubscriptionQueue())
    act(() => { result.current.enqueue(['1', '2']) })
    await waitFor(() => { expect(stateOf(result, '2')?.state).toBe('download-queued') })
    act(() => { fake.emit('subscriptionChanged', { id: '1', subscribed: false }) })
    act(() => { fake.emit('downloadProgress', { itemId: '1', status: 'error', percentage: 0 }) })
    await waitFor(() => { expect(stateOf(result, '2')?.state).toBe('downloading') })
    expect(result.current.entries.has('1')).toBe(false)
    fake.api.steam.subscribe.mockImplementation(() => new Promise(() => undefined))
    act(() => { result.current.enqueue(['1']) })
    act(() => { fake.emit('subscriptionChanged', { id: '1', subscribed: false }) })
    expect(stateOf(result, '1')?.state).toBe('subscribing')
  })

  it('takes over a download that worked out later', async () => {
    const { result } = renderHookWithProviders(() => useSubscriptionQueue())
    act(() => { result.current.enqueue(['1']) })
    await waitFor(() => { expect(stateOf(result, '1')?.state).toBe('downloading') })
    act(() => { fake.emit('downloadProgress', { itemId: '1', status: 'error', percentage: 0 }) })
    await waitFor(() => { expect(stateOf(result, '1')?.state).toBe('download-error') })
    act(() => { fake.emit('downloadProgress', { itemId: '1', status: 'completed', percentage: 100 }) })
    expect(stateOf(result, '1')?.state).toBe('done')
  })

  it('waits on as long as the download reports progress', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const { result } = renderHookWithProviders(() => useSubscriptionQueue())
      act(() => { result.current.enqueue(['1']) })
      await vi.waitFor(() => { expect(stateOf(result, '1')?.state).toBe('downloading') })
      for (const percentage of [10, 20, 30]) {
        await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
        act(() => { fake.emit('downloadProgress', { itemId: '1', status: 'downloading', percentage }) })
      }
      expect(stateOf(result, '1')).toEqual({ state: 'downloading', percentage: 30 })
      await act(async () => { await vi.advanceTimersByTimeAsync(91_000) })
      await vi.waitFor(() => { expect(stateOf(result, '1')?.state).toBe('download-error') })
    } finally {
      vi.useRealTimers()
    }
  })

  it('gives up on a download that goes quiet', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const { result } = renderHookWithProviders(() => useSubscriptionQueue())
      act(() => { result.current.enqueue(['1']) })
      await vi.waitFor(() => { expect(stateOf(result, '1')?.state).toBe('downloading') })
      await act(async () => { await vi.advanceTimersByTimeAsync(91_000) })
      await vi.waitFor(() => { expect(stateOf(result, '1')?.state).toBe('download-error') })
    } finally {
      vi.useRealTimers()
    }
  })
})
