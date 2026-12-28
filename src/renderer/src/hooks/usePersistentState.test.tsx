// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'
import { useSessionState } from './usePersistentState'

it('keeps a value per key when the key changes in place', () => {
  const { result, rerender } = renderHook(({ key }) => useSessionState(key, ''), { initialProps: { key: 'all' } })
  act(() => { result.current[1]('rain') })
  rerender({ key: 'creator' })
  expect(result.current[0]).toBe('')
  act(() => { result.current[1]((prev) => `${prev}sun`) })
  rerender({ key: 'all' })
  expect(result.current[0]).toBe('rain')
  rerender({ key: 'creator' })
  expect(result.current[0]).toBe('sun')
})
