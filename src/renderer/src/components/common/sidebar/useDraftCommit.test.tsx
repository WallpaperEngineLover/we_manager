// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useDraftCommit } from './useDraftCommit'

describe('useDraftCommit', () => {
  it('shows the draft while it exists and the saved value after it is committed', async () => {
    const save = vi.fn<(v: number) => Promise<void>>(() => Promise.resolve())
    const { result, rerender } = renderHook(({ saved }) => useDraftCommit(saved, save), { initialProps: { saved: 5 } })
    expect(result.current.value).toBe(5)
    act(() => { result.current.setDraft(9) })
    expect(result.current.value).toBe(9)
    await act(async () => { await result.current.commit(9) })
    expect(save).toHaveBeenCalledWith(9)
    expect(result.current.value).toBe(5)
    rerender({ saved: 9 })
    expect(result.current.value).toBe(9)
  })

  it('reports committing and drops the draft even when saving fails', async () => {
    let fail!: (e: Error) => void
    const save = vi.fn<(v: number) => Promise<void>>(() => new Promise((_, reject) => { fail = reject }))
    const { result } = renderHook(() => useDraftCommit<number>(1, save))
    act(() => { result.current.setDraft(2) })
    let pending!: Promise<void>
    act(() => { pending = result.current.commit(2) })
    expect(result.current.committing).toBe(true)
    await act(async () => { fail(new Error('no')); await pending.catch(() => undefined) })
    expect(result.current.committing).toBe(false)
    expect(result.current.value).toBe(1)
  })
})
