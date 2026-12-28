// @vitest-environment jsdom
import { act, waitFor } from '@testing-library/react'
import { useQuery } from '@tanstack/react-query'
import { expect, it } from 'vitest'
import { installElectronApi } from '../test-utils/electronApi'
import { renderHookWithProviders } from '../test-utils/render'
import { useAppEvents } from './useAppEvents'

it('loads the Workshop again once Steam runs, only when nothing is shown', async () => {
  const fake = installElectronApi()
  const asked = { failed: 0, shown: 0 }
  const { result } = renderHookWithProviders(() => {
    useAppEvents()
    const failed = useQuery({ queryKey: ['workshop', 'a'], queryFn: async () => { if (asked.failed++ === 0) throw new Error('Steam not running'); return 'page' } })
    const shown = useQuery({ queryKey: ['workshop', 'b'], queryFn: async () => { asked.shown++; return 'page' } })
    return { failed, shown }
  })
  await waitFor(() => { expect(result.current.failed.isError).toBe(true) })
  act(() => { fake.emit('steamStatus', false) })
  expect(asked.failed).toBe(1)
  act(() => { fake.emit('steamStatus', true) })
  await waitFor(() => { expect(result.current.failed.data).toBe('page') })
  expect(asked).toEqual({ failed: 2, shown: 1 })
})
