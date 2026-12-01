// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useTransientFlag, useTransientValue } from './useTransientFlag'

describe('useTransientFlag', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('drops the flag after the delay', () => {
    const { result } = renderHook(() => useTransientFlag(2000))
    act(() => { result.current[1]() })
    expect(result.current[0]).toBe(true)
    act(() => { vi.advanceTimersByTime(1999) })
    expect(result.current[0]).toBe(true)
    act(() => { vi.advanceTimersByTime(1) })
    expect(result.current[0]).toBe(false)
  })

  it('restarts the delay when raised again and lets the caller clear it early', () => {
    const { result } = renderHook(() => useTransientFlag(2000))
    act(() => { result.current[1]() })
    act(() => { vi.advanceTimersByTime(1500) })
    act(() => { result.current[1]() })
    act(() => { vi.advanceTimersByTime(1500) })
    expect(result.current[0]).toBe(true)
    act(() => { result.current[2](false) })
    expect(result.current[0]).toBe(false)
    act(() => { vi.advanceTimersByTime(5000) })
    expect(result.current[0]).toBe(false)
  })

  it('clears its timer on unmount', () => {
    const { result, unmount } = renderHook(() => useTransientFlag(2000))
    act(() => { result.current[1]() })
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('goes back to the idle value for other value types', () => {
    const { result } = renderHook(() => useTransientValue<string | null>(null, 3000))
    act(() => { result.current[1]('done') })
    expect(result.current[0]).toBe('done')
    act(() => { vi.advanceTimersByTime(3000) })
    expect(result.current[0]).toBeNull()
  })
})
