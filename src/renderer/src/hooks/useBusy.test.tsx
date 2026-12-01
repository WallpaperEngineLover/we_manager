// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useBusy } from './useBusy'

describe('useBusy', () => {
  it('is busy while the work runs, also when it throws', async () => {
    const { result } = renderHook(() => useBusy())
    let finish!: () => void
    let run!: Promise<void>
    act(() => { run = result.current[1](() => new Promise<void>((r) => { finish = r })) })
    expect(result.current[0]).toBe(true)
    await act(async () => { finish(); await run })
    expect(result.current[0]).toBe(false)
    await act(async () => { await result.current[1](() => Promise.reject(new Error('x'))).catch(() => undefined) })
    expect(result.current[0]).toBe(false)
  })
})
