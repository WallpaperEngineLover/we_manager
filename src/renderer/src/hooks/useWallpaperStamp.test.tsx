// @vitest-environment jsdom
import { QueryClient } from '@tanstack/react-query'
import { act, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { installElectronApi } from '../test-utils/electronApi'
import { renderHookWithProviders } from '../test-utils/render'
import { useSceneObjects } from '../components/common/sidebar/useSceneObjects'
import { steamQueryOptions } from '../utils/steam'
import { useWallpaperStamp } from './useWallpaperStamp'

const MINUTE = 60_000
const useObjects = () => useSceneObjects('/w/a', useWallpaperStamp('/w/a'), true)
// the app's own defaults, the shared test client keeps everything
const appClient = () => new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 5 * MINUTE } } })

afterEach(() => {
  vi.useRealTimers()
})

describe('what is read from a wallpaper', () => {
  it('survives a closed sidebar for the session, and is read again once a file changed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let stamp = 'one'
    const fake = installElectronApi({ lwe: { wallpaperStamp: () => stamp, listObjects: [{ id: '1' }] } })
    const client = appClient()
    const open = async () => {
      const view = renderHookWithProviders(useObjects, { client })
      await waitFor(() => { expect(view.result.current.data).toHaveLength(1) })
      return view
    }
    const first = await open()
    first.unmount()
    await act(async () => { await vi.advanceTimersByTimeAsync(60 * MINUTE) })
    const second = await open()
    expect(fake.api.lwe.listObjects).toHaveBeenCalledTimes(1)

    stamp = 'two'
    // back from another window, the page was visible all the time
    act(() => { window.dispatchEvent(new Event('focus')) })
    await waitFor(() => { expect(fake.api.lwe.listObjects).toHaveBeenCalledTimes(2) })
    second.unmount()
  })

  it('asks again for an empty answer after a while', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const fake = installElectronApi({ lwe: { wallpaperStamp: 'one', listObjects: [] } })
    const client = appClient()
    const first = renderHookWithProviders(useObjects, { client })
    await waitFor(() => { expect(first.result.current.data).toEqual([]) })
    first.unmount()
    await act(async () => { await vi.advanceTimersByTimeAsync(6 * MINUTE) })
    renderHookWithProviders(useObjects, { client })
    await waitFor(() => { expect(fake.api.lwe.listObjects).toHaveBeenCalledTimes(2) })
  })
})

describe('Workshop pages', () => {
  it('stay for half an hour after they were left', () => {
    expect(steamQueryOptions.gcTime).toBe(30 * MINUTE)
  })
})
