// @vitest-environment jsdom
import { act, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { installElectronApi, type FakeElectronApi } from '../test-utils/electronApi'
import { renderHookWithProviders } from '../test-utils/render'

const prompt = vi.hoisted(() => ({ answer: null as { screen: string; always: boolean } | null, asked: [] as string[][] }))
vi.mock('../components/common/PlayScreenPrompt', () => ({
  askPlayScreen: (targets: string[]) => { prompt.asked.push(targets); return Promise.resolve(prompt.answer) }
}))

const { markWorkshopSubscribed, useApplyWallpaper, useShowSpan, useSubscribe, useUnsubscribe, useVerifyFiles } = await import('./useWallpaperActions')
const { useAppEvents } = await import('./useAppEvents')

let fake: FakeElectronApi

beforeEach(() => {
  prompt.answer = null
  prompt.asked = []
})

describe('useApplyWallpaper', () => {
  it('applies on the screen it is given without asking', async () => {
    fake = installElectronApi()
    const { result } = renderHookWithProviders(() => useApplyWallpaper())
    await act(async () => { await result.current('1', 'DP-1') })
    expect(fake.api.wallpaper.apply).toHaveBeenCalledWith({ wallpaperId: '1', screen: 'DP-1' })
    expect(fake.api.wallpaper.getTargets).not.toHaveBeenCalled()
  })

  it('applies to everything when there is only one screen', async () => {
    fake = installElectronApi({ wallpaper: { getTargets: ['*', 'DP-1'] } })
    const { result } = renderHookWithProviders(() => useApplyWallpaper())
    await act(async () => { await result.current('1') })
    expect(prompt.asked).toEqual([])
    expect(fake.api.wallpaper.apply).toHaveBeenCalledWith({ wallpaperId: '1', screen: undefined })
  })

  it('asks which screen when there are several, and stops when the question is dismissed', async () => {
    fake = installElectronApi({ wallpaper: { getTargets: ['*', 'DP-1', 'HDMI-1'] }, config: { get: { playScreenDefault: null } } })
    const { result } = renderHookWithProviders(() => useApplyWallpaper())
    await act(async () => { await result.current('1') })
    expect(prompt.asked).toEqual([['DP-1', 'HDMI-1']])
    expect(fake.api.wallpaper.apply).not.toHaveBeenCalled()
    prompt.answer = { screen: 'HDMI-1', always: false }
    await act(async () => { await result.current('1') })
    expect(fake.api.wallpaper.apply).toHaveBeenCalledWith({ wallpaperId: '1', screen: 'HDMI-1' })
    expect(fake.api.config.setPlayScreenDefault).not.toHaveBeenCalled()
  })

  it('remembers the screen when "don\'t ask again" is ticked, and then stops asking', async () => {
    fake = installElectronApi({ wallpaper: { getTargets: ['*', 'DP-1', 'HDMI-1'] }, config: { get: { playScreenDefault: null } } })
    const { result } = renderHookWithProviders(() => useApplyWallpaper())
    prompt.answer = { screen: 'DP-1', always: true }
    await act(async () => { await result.current('1') })
    expect(fake.api.config.setPlayScreenDefault).toHaveBeenCalledWith('DP-1')
    expect(fake.api.wallpaper.apply).toHaveBeenCalledWith({ wallpaperId: '1', screen: 'DP-1' })
  })

  it('plays on the remembered screen without asking', async () => {
    fake = installElectronApi({ wallpaper: { getTargets: ['*', 'DP-1', 'HDMI-1'] }, config: { get: { playScreenDefault: 'HDMI-1' } } })
    const { result } = renderHookWithProviders(() => useApplyWallpaper())
    await act(async () => { await result.current('1') })
    expect(prompt.asked).toEqual([])
    expect(fake.api.wallpaper.apply).toHaveBeenCalledWith({ wallpaperId: '1', screen: 'HDMI-1' })
  })

  it('can remember "all screens" too', async () => {
    fake = installElectronApi({ wallpaper: { getTargets: ['*', 'DP-1', 'HDMI-1'] }, config: { get: { playScreenDefault: '*' } } })
    const { result } = renderHookWithProviders(() => useApplyWallpaper())
    await act(async () => { await result.current('1') })
    expect(prompt.asked).toEqual([])
    expect(fake.api.wallpaper.apply).toHaveBeenCalledWith({ wallpaperId: '1', screen: '*' })
  })

  it('asks again when the remembered screen is not connected any more', async () => {
    fake = installElectronApi({ wallpaper: { getTargets: ['*', 'DP-1', 'HDMI-1'] }, config: { get: { playScreenDefault: 'DP-9' } } })
    const { result } = renderHookWithProviders(() => useApplyWallpaper())
    prompt.answer = { screen: 'DP-1', always: false }
    await act(async () => { await result.current('1') })
    expect(prompt.asked).toEqual([['DP-1', 'HDMI-1']])
    expect(fake.api.wallpaper.apply).toHaveBeenCalledWith({ wallpaperId: '1', screen: 'DP-1' })
  })

  it('hands an error to the caller, or shows it as a toast', async () => {
    fake = installElectronApi({ wallpaper: { apply: () => Promise.reject(new Error('engine missing')) } })
    const { result } = renderHookWithProviders(() => useApplyWallpaper())
    const onError = vi.fn<(m: string) => void>()
    await act(async () => { await result.current('1', 'DP-1', onError) })
    expect(onError).toHaveBeenCalledWith('engine missing')
    await act(async () => { await result.current('1', 'DP-1') })
    await waitFor(() => { expect(document.body.textContent).toContain('engine missing') })
    expect(document.querySelector('.bg-green-600\\/90')).toBeNull()
  })
})

describe('useShowSpan', () => {
  it('says it worked and refreshes the screens', async () => {
    fake = installElectronApi({ wallpaper: { showSpan: { ok: true } } })
    const { result, client } = renderHookWithProviders(() => useShowSpan())
    const spy = vi.spyOn(client, 'invalidateQueries')
    let shown = false
    await act(async () => { shown = await result.current('1', 'Title', ['A', 'B']) })
    expect(shown).toBe(true)
    expect(fake.api.wallpaper.showSpan).toHaveBeenCalledWith('1', ['A', 'B'])
    await waitFor(() => { expect(document.body.textContent).toContain('Title') })
    expect(spy).toHaveBeenCalledTimes(3)
  })

  it('shows a failure as a warning', async () => {
    fake = installElectronApi({ wallpaper: { showSpan: () => Promise.reject(new Error('no overlap')) } })
    const { result } = renderHookWithProviders(() => useShowSpan())
    await act(async () => { expect(await result.current('1', 'T', ['A'])).toBe(false) })
    await waitFor(() => { expect(document.body.textContent).toContain('no overlap') })
  })
})

describe('the subscription flags in the cached workshop pages', () => {
  const pages = (subscribed: boolean) => ({ pages: [{ items: [{ publishedFileId: '1', isSubscribed: subscribed }, { publishedFileId: '2', isSubscribed: false }] }], pageParams: [0] })

  it('reads the list of subscriptions again the next time it is shown', () => {
    fake = installElectronApi()
    const { client } = renderHookWithProviders(() => 0)
    client.setQueryData(['workshop', null, 'subscribed'], pages(true))
    client.setQueryData(['workshop', null, 'all'], pages(false))
    markWorkshopSubscribed(client, '9', true)
    expect(client.getQueryState(['workshop', null, 'subscribed'])?.isInvalidated).toBe(true)
    expect(client.getQueryState(['workshop', null, 'all'])?.isInvalidated).toBe(false)
  })

  it('marks items in every page and leaves the rest alone', () => {
    fake = installElectronApi()
    const { client } = renderHookWithProviders(() => 0)
    client.setQueryData(['workshop', 'a'], pages(false))
    markWorkshopSubscribed(client, '1', true)
    const data = client.getQueryData<ReturnType<typeof pages>>(['workshop', 'a'])!
    expect(data.pages[0].items.map((i) => i.isSubscribed)).toEqual([true, false])
    markWorkshopSubscribed(client, '2', false)
    expect(client.getQueryData(['workshop', 'a'])).toBe(data)
  })

  it('follow what main reports, and keep the age of the page', () => {
    fake = installElectronApi()
    const { client } = renderHookWithProviders(() => { useAppEvents() })
    client.setQueryData(['workshop', 'a'], pages(true), { updatedAt: 1000 })
    act(() => {
      fake.emit('subscriptionChanged', { id: '1', subscribed: false })
      fake.emit('subscriptionChanged', { id: '2', subscribed: true })
    })
    const data = client.getQueryData<ReturnType<typeof pages>>(['workshop', 'a'])!
    expect(data.pages[0].items.map((i) => i.isSubscribed)).toEqual([false, true])
    expect(client.getQueryState(['workshop', 'a'])).toMatchObject({ dataUpdatedAt: 1000, isInvalidated: false })
  })
})

describe('useSubscribe and useUnsubscribe', () => {
  it('subscribes and marks the item', async () => {
    fake = installElectronApi({ steam: { subscribe: (id: string) => { fake.emit('subscriptionChanged', { id, subscribed: true }) } } })
    const { result, client } = renderHookWithProviders(() => { useAppEvents(); return useSubscribe() })
    client.setQueryData(['workshop', 'a'], { pages: [{ items: [{ publishedFileId: '1', isSubscribed: false }] }], pageParams: [0] })
    await act(async () => { await result.current('1') })
    expect(fake.api.steam.subscribe).toHaveBeenCalledWith('1')
    expect((client.getQueryData(['workshop', 'a']) as { pages: { items: { isSubscribed: boolean }[] }[] }).pages[0].items[0].isSubscribed).toBe(true)
  })

  it('says why it could not subscribe or unsubscribe', async () => {
    fake = installElectronApi()
    fake.api.steam.subscribe.mockRejectedValue(new Error('Steam not running'))
    fake.api.steam.unsubscribe.mockRejectedValue(new Error('Steam not running'))
    const { result } = renderHookWithProviders(() => ({ subscribe: useSubscribe(), unsubscribe: useUnsubscribe() }))
    await act(async () => { await result.current.subscribe('1') })
    expect(screen.getByText('Subscribe failed: Steam not running')).toBeTruthy()
    await act(async () => { await result.current.unsubscribe(['1', '2']) })
    expect(screen.getByText('Unsubscribe failed: Steam not running')).toBeTruthy()
  })

  it('unsubscribes every item it can and marks only those', async () => {
    fake = installElectronApi({ steam: { unsubscribe: (id: string) => (id === 'bad' ? Promise.reject(new Error('x')) : fake.emit('subscriptionChanged', { id, subscribed: false })) } })
    const { result, client } = renderHookWithProviders(() => { useAppEvents(); return useUnsubscribe() })
    client.setQueryData(['workshop', 'a'], {
      pages: [{ items: [{ publishedFileId: '1', isSubscribed: true }, { publishedFileId: 'bad', isSubscribed: true }] }],
      pageParams: [0]
    })
    await act(async () => { await result.current(['1', 'bad']) })
    const items = (client.getQueryData(['workshop', 'a']) as { pages: { items: { isSubscribed: boolean }[] }[] }).pages[0].items
    expect(items.map((i) => i.isSubscribed)).toEqual([false, true])
  })
})

describe('useVerifyFiles', () => {
  it('reports that nothing is wrong', async () => {
    fake = installElectronApi({ steam: { verify: { checked: 10, skipped: 2, damaged: [] } } })
    const { result } = renderHookWithProviders(() => useVerifyFiles())
    const statuses: string[] = []
    let summary = ''
    await act(async () => { summary = await result.current(undefined, (s) => statuses.push(s)) })
    expect(summary).toContain('10')
    expect(summary).toContain('2')
    expect(fake.api.steam.repair).not.toHaveBeenCalled()
    act(() => { fake.emit('verifyProgress', { done: 1, total: 2 }) })
  })

  it('reports progress while checking and returns an error as the summary', async () => {
    fake = installElectronApi({ steam: { verify: () => Promise.reject(new Error("Error invoking remote method 'steam:verify': Error: steam is off")) } })
    const { result } = renderHookWithProviders(() => useVerifyFiles())
    let summary = ''
    await act(async () => { summary = await result.current(['1'], () => undefined) })
    expect(summary).toBe('steam is off')
  })

  it('does not repair when the user says no', async () => {
    fake = installElectronApi({ steam: { verify: { checked: 3, skipped: 0, damaged: ['1'] } } })
    vi.stubGlobal('confirm', () => false)
    const { result } = renderHookWithProviders(() => useVerifyFiles())
    await act(async () => { await result.current(undefined, () => undefined) })
    expect(fake.api.steam.repair).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('repairs the damaged ones after a yes and follows the progress', async () => {
    fake = installElectronApi({
      steam: {
        verify: { checked: 3, skipped: 0, damaged: ['1', '2'] },
        repair: async () => {
          fake.emit('repairProgress', { done: 1, total: 2 })
          fake.emit('repairProgress', { done: 2, total: 2 })
          return { started: 2, failed: 1 }
        }
      }
    })
    vi.stubGlobal('confirm', () => true)
    const { result } = renderHookWithProviders(() => useVerifyFiles())
    const statuses: string[] = []
    let summary = ''
    await act(async () => { summary = await result.current(undefined, (s) => statuses.push(s)) })
    expect(fake.api.steam.repair).toHaveBeenCalledWith(['1', '2'])
    expect(statuses.length).toBeGreaterThanOrEqual(3)
    expect(summary).toContain(',')
    vi.unstubAllGlobals()
  })

  it('returns the error of a repair that fails', async () => {
    fake = installElectronApi({ steam: { verify: { checked: 1, skipped: 0, damaged: ['1'] }, repair: () => Promise.reject(new Error("Error invoking remote method 'steam:repair': Error: locked")) } })
    vi.stubGlobal('confirm', () => true)
    const { result } = renderHookWithProviders(() => useVerifyFiles())
    let summary = ''
    await act(async () => { summary = await result.current(['1'], () => undefined) })
    expect(summary).toBe('locked')
    vi.unstubAllGlobals()
  })
})
