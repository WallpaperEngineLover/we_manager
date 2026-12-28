// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useDraftCommit } from './useDraftCommit'

function heldSaves() {
  const ends: { done: () => void; fail: () => void }[] = []
  const save = vi.fn<(v: number) => Promise<void>>(() => new Promise((resolve, reject) => { ends.push({ done: resolve, fail: () => { reject(new Error('no')) } }) }))
  return { ends, save }
}

describe('useDraftCommit', () => {
  it('shows the draft, then the value being saved, then the saved one', async () => {
    const { ends, save } = heldSaves()
    const { result, rerender } = renderHook(({ saved }) => useDraftCommit('a', saved, save), { initialProps: { saved: 5 } })
    act(() => { result.current.setDraft(9) })
    expect([result.current.value, result.current.committed]).toEqual([9, 5])
    act(() => { result.current.commit(9) })
    expect([result.current.value, result.current.committing]).toEqual([9, true])
    rerender({ saved: 9 })
    await act(async () => { ends[0].done() })
    expect([result.current.value, result.current.committing]).toEqual([9, false])
  })

  it('sends the last value entered during a save after it, and leaves a drag alone', async () => {
    const { ends, save } = heldSaves()
    const { result } = renderHook(() => useDraftCommit<number>('a', 1, save))
    act(() => { result.current.commit(2) })
    act(() => { result.current.commit(3) })
    act(() => { result.current.commit(4) })
    expect(save).toHaveBeenCalledTimes(1)
    act(() => { result.current.setDraft(7) })
    await act(async () => { ends[0].done() })
    expect(save.mock.calls).toEqual([[2], [4]])
    expect([result.current.value, result.current.committed]).toEqual([7, 4])
  })

  it('goes back to the saved value when saving fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { ends, save } = heldSaves()
    const { result } = renderHook(() => useDraftCommit<number>('a', 1, save))
    act(() => { result.current.commit(2) })
    await act(async () => { ends[0].fail() })
    expect([result.current.value, result.current.committing]).toEqual([1, false])
  })

  it('keeps edits with the wallpaper they were made on', async () => {
    const first = heldSaves()
    const second = heldSaves()
    const { result, rerender } = renderHook(({ id, save }) => useDraftCommit<number>(id, 1, save), { initialProps: { id: 'a', save: first.save } })
    act(() => { result.current.commit(2) })
    act(() => { result.current.commit(3); result.current.setDraft(4) })
    rerender({ id: 'b', save: second.save })
    expect([result.current.value, result.current.committing]).toEqual([1, false])
    await act(async () => { first.ends[0].done() })
    expect(first.save.mock.calls).toEqual([[2], [3]])
    expect(second.save).not.toHaveBeenCalled()
  })
})
