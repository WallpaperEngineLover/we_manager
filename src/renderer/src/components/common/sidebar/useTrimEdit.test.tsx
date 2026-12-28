// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useTrimEdit } from './useTrimEdit'

const seg = (start: number, end?: number) => ({ start, ...(end === undefined ? {} : { end }) })

function setup(segments = [seg(0, 10)], duration: number | null = 60) {
  const onCommit = vi.fn<(s: unknown[]) => Promise<void>>(() => Promise.resolve())
  const onPreview = vi.fn<(s: unknown[], seek?: number) => void>()
  const hook = renderHook(({ segments: s }) => useTrimEdit('a', s as never, duration, onCommit as never, onPreview as never), { initialProps: { segments } })
  return { ...hook, onCommit, onPreview }
}

describe('useTrimEdit', () => {
  it('shows the saved parts and selects the first', () => {
    const { result } = setup([seg(0, 10), seg(20, 30)])
    expect(result.current.rows).toHaveLength(2)
    expect(result.current.index).toBe(0)
    expect(result.current.part).toMatchObject({ start: 0, end: 10 })
  })

  it('has no part when nothing is trimmed', () => {
    const { result } = setup([])
    expect(result.current.rows).toEqual([])
    expect(result.current.part).toBeUndefined()
  })

  it('previews a slide without saving and saves it on commit', async () => {
    const { result, onPreview, onCommit } = setup()
    act(() => { result.current.slide('end', 20) })
    expect(result.current.rows[0]).toMatchObject({ end: 20 })
    expect(onPreview).toHaveBeenCalled()
    expect(onCommit).not.toHaveBeenCalled()
    await act(async () => { result.current.commitSlide('end', 25); await Promise.resolve() })
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(result.current.rows[0]).toMatchObject({ end: 10 })
  })

  it('adds a part, selecting it, and removes one', async () => {
    const { result, onCommit } = setup()
    expect(result.current.newPart()).not.toBeNull()
    await act(async () => { result.current.addPart(); await Promise.resolve() })
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect((onCommit.mock.calls[0][0] as unknown[]).length).toBe(2)
    await act(async () => { result.current.removePart(0); await Promise.resolve() })
    expect(onCommit).toHaveBeenCalledTimes(2)
    expect((onCommit.mock.calls[1][0] as unknown[]).length).toBe(0)
  })

  it('commits typed times and forgets text that does not parse', async () => {
    const { result, onCommit } = setup()
    act(() => { result.current.typeText('0-end', '0:05') })
    expect(result.current.texts['0-end']).toBe('0:05')
    await act(async () => { result.current.commitText(0, 'end', '0:05'); await Promise.resolve() })
    expect(onCommit).toHaveBeenCalledTimes(1)
    act(() => { result.current.typeText('0-start', 'abc') })
    act(() => { result.current.commitText(0, 'start', 'abc') })
    expect(result.current.texts['0-start']).toBeUndefined()
    expect(onCommit).toHaveBeenCalledTimes(1)
  })

  it('clears the draft and the texts after a commit', async () => {
    const { result } = setup()
    act(() => { result.current.slide('end', 20); result.current.typeText('0-end', 'x') })
    await act(async () => { result.current.commit([seg(0, 5)]) })
    expect(result.current.busy).toBe(false)
    expect(result.current.texts).toEqual({})
    expect(result.current.rows[0]).toMatchObject({ end: 10 })
  })

  it('takes the last step of the slider as the end of the video', async () => {
    const { result, onCommit } = setup([seg(0, 8)], 10.04)
    act(() => { result.current.slide('end', 9.9) })
    expect(result.current.rows[0].end).toBe(9.9)
    await act(async () => { result.current.commitSlide('end', 10) })
    expect(onCommit).toHaveBeenCalledWith([])
  })

  it('reads an open end as the duration', () => {
    const { result } = setup([seg(5)])
    expect(result.current.endOf(result.current.rows[0])).toBe(60)
  })
})
