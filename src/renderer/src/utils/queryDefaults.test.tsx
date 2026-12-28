// @vitest-environment jsdom
import { act, screen, waitFor } from '@testing-library/react'
import { onlineManager, useQuery } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import DetailSidebar from '../components/common/DetailSidebar'
import { usePlaylists } from '../hooks/queries'
import { t } from '../i18n'
import { installElectronApi } from '../test-utils/electronApi'
import { renderHookWithProviders, renderWithProviders } from '../test-utils/render'
import { steamQueryOptions } from './steam'

const noop = () => {}

const network = (state: 'online' | 'offline') => { act(() => { onlineManager.setOnline(state === 'online') }) }

afterEach(() => { network('online') })

it('reads local lists again without a network', async () => {
  const fake = installElectronApi({ playlist: { getAll: [{ id: 'a' }] } })
  const { result, client } = renderHookWithProviders(() => usePlaylists())
  await waitFor(() => { expect(result.current).toHaveLength(1) })
  network('offline')
  fake.api.playlist.getAll.mockResolvedValue([{ id: 'a' }, { id: 'b' }])
  await act(async () => { await client.invalidateQueries({ queryKey: ['playlists'] }) })
  await waitFor(() => { expect(result.current).toHaveLength(2) })
})

it('loads a Workshop page that failed without a network once it is back, and leaves a loaded one alone', async () => {
  network('offline')
  const failed = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error('no connection')).mockResolvedValue('page')
  const loaded = vi.fn<() => Promise<string>>().mockResolvedValue('page')
  const { result } = renderHookWithProviders(() => [
    useQuery({ queryKey: ['failed'], queryFn: failed, ...steamQueryOptions, retry: false }),
    useQuery({ queryKey: ['loaded'], queryFn: loaded, ...steamQueryOptions, retry: false })
  ])
  await waitFor(() => { expect(result.current[0].error).toBeTruthy() })
  await waitFor(() => { expect(result.current[1].data).toBe('page') })
  network('online')
  await waitFor(() => { expect(result.current[0].data).toBe('page') })
  expect(loaded).toHaveBeenCalledTimes(1)
})

it('takes the error off a loaded Workshop page that could not be refreshed without a network', async () => {
  const read = vi.fn<() => Promise<string>>().mockResolvedValueOnce('old').mockRejectedValueOnce(new Error('no connection')).mockResolvedValue('new')
  const { client } = renderHookWithProviders(() => useQuery({ queryKey: ['page'], queryFn: read, ...steamQueryOptions, retry: false }))
  const page = () => client.getQueryState(['page'])
  await waitFor(() => { expect(page()?.data).toBe('old') })
  network('offline')
  await act(async () => { await client.invalidateQueries({ queryKey: ['page'] }) })
  expect(page()).toMatchObject({ status: 'error', data: 'old' })
  network('online')
  await waitFor(() => { expect(page()).toMatchObject({ status: 'success', data: 'new' }) })
})

it('does not take an item for gone from Steam because it was opened without a network', async () => {
  const fake = installElectronApi({ workshop: { getItem: () => (onlineManager.isOnline() ? { title: 'From Steam', tags: [] } : null) } })
  network('offline')
  renderWithProviders(
    <DetailSidebar id="1" fallbackTitle="From the library" fallbackTags={[]} isSubscribed canPlay onClose={noop} onSubscribe={noop} onUnsubscribe={noop} onPlay={noop} />
  )
  await waitFor(() => { expect(fake.api.library.getOne).toHaveBeenCalled() })
  expect(screen.queryByTitle(t('vote.unavailable'))).toBeNull()
  network('online')
  await waitFor(() => { expect(screen.getAllByText('From Steam').length).toBeGreaterThan(0) })
})
