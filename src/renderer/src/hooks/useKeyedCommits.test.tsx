// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useKeyedCommits } from './useKeyedCommits'

describe('useKeyedCommits', () => {
  it('shows the saved values and a value right away while it is being saved', async () => {
    let finish!: () => void
    const save = vi.fn<(next: Record<string, number>) => Promise<void>>(() => new Promise<void>((r) => { finish = r }))
    const { result, rerender } = renderHook(({ saved }) => useKeyedCommits('s', saved, save), { initialProps: { saved: { a: 1, b: 2 } as Record<string, number> } })
    expect(result.current.values).toEqual({ a: 1, b: 2 })
    act(() => { result.current.commit('a', 5) })
    expect(result.current.values).toEqual({ a: 5, b: 2 })
    await vi.waitFor(() => { expect(save).toHaveBeenCalledWith({ a: 5, b: 2 }) })
    await act(async () => { finish(); await Promise.resolve() })
    rerender({ saved: { a: 5, b: 2 } })
    await vi.waitFor(() => { expect(result.current.values).toEqual({ a: 5, b: 2 }) })
  })

  it('sends changes made while a save runs together in the next one', async () => {
    const releases: (() => void)[] = []
    const save = vi.fn<(next: Record<string, number>) => Promise<void>>(() => new Promise<void>((r) => { releases.push(r) }))
    const { result } = renderHook(() => useKeyedCommits('s', { a: 1, b: 2 } as Record<string, number>, save))
    act(() => { result.current.commit('a', 5) })
    await vi.waitFor(() => { expect(save).toHaveBeenCalledTimes(1) })
    act(() => { result.current.commit('b', 7); result.current.commit('a', 6) })
    await act(async () => { releases[0](); await Promise.resolve() })
    await vi.waitFor(() => { expect(save).toHaveBeenCalledTimes(2) })
    expect(save.mock.calls[1][0]).toEqual({ a: 6, b: 7 })
    await act(async () => { releases[1](); await Promise.resolve() })
  })

  it('keeps what was typed in one scope away from another', () => {
    const save = vi.fn<(next: Record<string, number>) => Promise<void>>(() => new Promise<void>(() => undefined))
    const { result, rerender } = renderHook(({ scope }) => useKeyedCommits(scope, { a: 1 } as Record<string, number>, save), { initialProps: { scope: 'one' } })
    act(() => { result.current.commit('a', 9) })
    expect(result.current.values.a).toBe(9)
    rerender({ scope: 'two' })
    expect(result.current.values.a).toBe(1)
  })
})
