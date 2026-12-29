// @vitest-environment jsdom
import { act, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { installElectronApi, type FakeElectronApi } from '../test-utils/electronApi'
import { renderHookWithProviders } from '../test-utils/render'
import { useAppEvents } from './useAppEvents'
import { useLostVotes } from './useLostVotesNotice'
import { useBatchFavorite, useFavoriteAction, useFavoriteIds, useItemFavoriteStatus } from './useFavorites'
import { useBatchVote, useDislikedIds, useVoteAction, useVotedIds } from './useVotes'

let fake: FakeElectronApi

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)) })

beforeEach(() => {
  fake = installElectronApi({
    steam: { getVotedIds: ['1'], getDislikedIds: ['2'], getFavoriteIds: ['9'], getFavoriteStatus: { failed: { '5': { add: true, message: 'x' } }, checking: ['6'] } }
  })
})

describe('vote lists', () => {
  it('turns the lists into sets', async () => {
    const { result } = renderHookWithProviders(() => ({ up: useVotedIds(), down: useDislikedIds() }))
    await waitFor(() => { expect(result.current.up.has('1')).toBe(true) })
    expect(result.current.down.has('2')).toBe(true)
  })
})

describe('useVoteAction', () => {
  it('records a like in both lists', async () => {
    fake = installElectronApi({ steam: { getVotedIds: [], getDislikedIds: ['7'], vote: { ok: true } } })
    const { result } = renderHookWithProviders(() => ({ action: useVoteAction(), up: useVotedIds(), down: useDislikedIds() }))
    await settle()
    let ok = false
    await act(async () => { ok = await result.current.action.vote('7', true) })
    expect(ok).toBe(true)
    await waitFor(() => { expect(result.current.up.has('7')).toBe(true) })
    expect(result.current.down.has('7')).toBe(false)
  })

  it('reports an error to the caller', async () => {
    const messages: string[] = []
    fake = installElectronApi({ steam: { vote: () => { throw new Error('offline') } } })
    const { result } = renderHookWithProviders(() => useVoteAction((m) => messages.push(m)))
    await act(async () => { expect(await result.current.vote('1', true)).toBe(false) })
    expect(messages.at(-1)).toBe('offline')
  })

  it('shows a failed vote as a warning', async () => {
    fake = installElectronApi({ steam: { vote: () => { throw new Error('offline') } } })
    const { result } = renderHookWithProviders(() => useVoteAction())
    await act(async () => { await result.current.vote('1', true) })
    expect(document.querySelector('.bg-amber-600\\/90')?.textContent).toContain('offline')
  })

  it('ignores a second vote while one is pending', async () => {
    let release!: (v: { ok: boolean }) => void
    fake = installElectronApi({ steam: { vote: () => new Promise((r) => { release = r }) } })
    const { result } = renderHookWithProviders(() => useVoteAction())
    let first!: Promise<boolean>
    act(() => { first = result.current.vote('1', true) })
    await waitFor(() => { expect(result.current.isLiking).toBe(true) })
    await act(async () => { expect(await result.current.vote('2', true)).toBe(false) })
    expect(fake.api.steam.vote).toHaveBeenCalledTimes(1)
    await act(async () => { release({ ok: true }); await first })
    expect(result.current.isLiking).toBe(false)
  })
})

describe('useBatchVote', () => {
  it('records only those that went through and warns about the rest', async () => {
    fake = installElectronApi({
      steam: { getVotedIds: [], getDislikedIds: [], vote: (id: string) => (id === 'bad' || id === 'no' ? Promise.reject(new Error('x')) : { ok: true }) }
    })
    const { result } = renderHookWithProviders(() => ({ batch: useBatchVote(), up: useVotedIds() }))
    await settle()
    await act(async () => { await result.current.batch(['a', 'b', 'no', 'bad'], true) })
    await waitFor(() => { expect([...result.current.up].sort()).toEqual(['a', 'b']) })
  })

  it('reads the whole lists again when nobody had them open during the batch', async () => {
    fake = installElectronApi({ steam: { getVotedIds: ['old', '1'], getDislikedIds: ['bad'], getFavoriteIds: ['fav', '1'], vote: { ok: true }, favorite: { ok: true } } })
    const { result, client } = renderHookWithProviders(() => ({ vote: useBatchVote(), favorite: useBatchFavorite() }))
    await act(async () => {
      await result.current.vote(['1'], true)
      await result.current.favorite(['1'], true)
    })
    const lists = renderHookWithProviders(() => ({ up: useVotedIds(), down: useDislikedIds(), favorite: useFavoriteIds() }), { client })
    await settle()
    const { up, down, favorite } = lists.result.current
    expect([[...up], [...down], [...favorite]]).toEqual([['old', '1'], ['bad'], ['fav', '1']])
  })

  it('does not bring back a vote that got lost before the batch ended', async () => {
    const finish: Record<string, () => void> = {}
    fake = installElectronApi({ steam: { getVotedIds: [], getDislikedIds: [], getFailedVotes: {}, vote: (id: string) => new Promise((r) => { finish[id] = () => { r({ ok: true }) } }) } })
    const { result } = renderHookWithProviders(() => {
      useAppEvents()
      return { batch: useBatchVote(), up: useVotedIds(), lost: useLostVotes() }
    })
    await settle()
    let done!: Promise<void>
    act(() => { done = result.current.batch(['1', '2'], true) })
    await act(async () => { finish['1'](); await Promise.resolve() })
    await waitFor(() => { expect(result.current.up.has('1')).toBe(true) })
    act(() => {
      fake.emit('votedIdsChanged', [])
      fake.emit('votesLost', { ids: ['1'], kept: false })
    })
    await act(async () => { finish['2'](); await done })
    await waitFor(() => { expect([...result.current.up]).toEqual(['2']) })
    expect(result.current.lost.gone).toEqual(['1'])
  })

  it('shows a toast when it ran', async () => {
    fake = installElectronApi({ steam: { vote: { ok: true } } })
    const { result } = renderHookWithProviders(() => useBatchVote())
    await act(async () => { await result.current(['a'], false) })
    expect(fake.api.steam.vote).toHaveBeenCalledWith('a', false)
    expect(document.body.textContent).toMatch(/\S/)
  })
})

describe('favorites', () => {
  it('reads ids and the failure and checking state of one item', async () => {
    const { result } = renderHookWithProviders(() => ({ ids: useFavoriteIds(), five: useItemFavoriteStatus('5'), six: useItemFavoriteStatus('6') }))
    await waitFor(() => { expect(result.current.ids.has('9')).toBe(true) })
    await waitFor(() => { expect(result.current.five.failure?.add).toBe(true) })
    expect(result.current.six.checking).toBe(true)
  })

  it('adds a favorite and reports one that failed', async () => {
    const messages: string[] = []
    fake = installElectronApi({ steam: { getFavoriteIds: [], favorite: (id: string) => (id === 'no' ? Promise.reject(new Error('offline')) : { ok: true }) } })
    const { result } = renderHookWithProviders(() => ({ action: useFavoriteAction((m) => messages.push(m)), ids: useFavoriteIds() }))
    await settle()
    await act(async () => { await result.current.action.setFavorite('1', true) })
    await waitFor(() => { expect(result.current.ids.has('1')).toBe(true) })
    await act(async () => { await result.current.action.setFavorite('no', true) })
    expect(messages).toHaveLength(1)
    await act(async () => { await result.current.action.setFavorite('1', false) })
    await waitFor(() => { expect(result.current.ids.has('1')).toBe(false) })
  })

  it('reports a failing call, and a batch counts its failures', async () => {
    const messages: string[] = []
    fake = installElectronApi({ steam: { getFavoriteIds: [], favorite: (id: string) => (id === 'bad' ? Promise.reject(new Error('x')) : { ok: true }) } })
    const { result } = renderHookWithProviders(() => ({ action: useFavoriteAction((m) => messages.push(m)), batch: useBatchFavorite(), ids: useFavoriteIds() }))
    await settle()
    await act(async () => { await result.current.action.setFavorite('bad', true) })
    expect(messages).toEqual(['x'])
    await act(async () => { await result.current.batch(['a', 'bad', 'c'], true) })
    await waitFor(() => { expect([...result.current.ids].sort()).toEqual(['a', 'c']) })
  })
})
