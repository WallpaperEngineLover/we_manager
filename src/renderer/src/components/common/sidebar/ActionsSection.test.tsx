// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ItemVote, WallpaperMeta } from '@shared/types'
import { installElectronApi, type FakeElectronApi } from '../../../test-utils/electronApi'
import { renderWithProviders } from '../../../test-utils/render'
import { t } from '../../../i18n'
import ActionsSection from './ActionsSection'

const NO_VOTE: ItemVote = { liked: false, disliked: false }
let fake: FakeElectronApi

type Props = Parameters<typeof ActionsSection>[0]
function props(extra: Partial<Props> = {}): Props {
  return {
    id: '123', workshopId: true, unavailable: false, canPlay: true, isSubscribed: false, creatorSteamId: undefined,
    meta: { id: '123', title: 'T', type: 'scene' } as WallpaperMeta, localPath: '/lib/123', lweInstalled: true,
    perScreen: false, targets: ['*'], playScreen: '*', onPlayScreenChange: vi.fn<Props['onPlayScreenChange']>(), currentSpan: null,
    onPlay: vi.fn<Props['onPlay']>(() => Promise.resolve()), onSubscribe: vi.fn<Props['onSubscribe']>(), onUnsubscribe: vi.fn<Props['onUnsubscribe']>(() => Promise.resolve()),
    ...extra
  }
}

beforeEach(() => {
  fake = installElectronApi({ steam: { getVotedIds: [], getDislikedIds: [], getFavoriteIds: [], getFavoriteStatus: { failed: {}, checking: [] }, checkVote: NO_VOTE } })
})

describe('ActionsSection', () => {
  it('plays on the chosen screen only in per-screen mode', async () => {
    const shared = props()
    const { unmount } = renderWithProviders(<ActionsSection {...shared} />)
    fireEvent.click(screen.getByText(t('play.wallpaper')))
    await waitFor(() => { expect(shared.onPlay).toHaveBeenCalledWith(undefined) })
    unmount()
    const per = props({ perScreen: true, targets: ['*', 'A', 'B'], playScreen: 'B' })
    renderWithProviders(<ActionsSection {...per} />)
    fireEvent.click(screen.getByText(t('play.wallpaper')))
    await waitFor(() => { expect(per.onPlay).toHaveBeenCalledWith('B') })
  })

  it('has no play button for a wallpaper that cannot play, and blocks it without the engine', () => {
    const none = renderWithProviders(<ActionsSection {...props({ canPlay: false })} />)
    expect(screen.queryByText(t('play.wallpaper'))).toBeNull()
    none.unmount()
    renderWithProviders(<ActionsSection {...props({ lweInstalled: false })} />)
    expect((screen.getByText(t('play.wallpaper')).closest('button') as HTMLButtonElement).disabled).toBe(true)
  })

  it('ignores a second click while the first is starting', async () => {
    let finish!: () => void
    const p = props({ onPlay: vi.fn<Props['onPlay']>(() => new Promise<void>((r) => { finish = r })) })
    renderWithProviders(<ActionsSection {...p} />)
    const play = screen.getByText(t('play.wallpaper')).closest('button')!
    fireEvent.click(play)
    fireEvent.click(play)
    expect(p.onPlay).toHaveBeenCalledTimes(1)
    finish()
    await waitFor(() => { expect(play.disabled).toBe(false) })
  })

  it('subscribes when not subscribed', () => {
    const p = props()
    renderWithProviders(<ActionsSection {...p} />)
    fireEvent.click(screen.getByText(t('subscribe.subscribe')))
    expect(p.onSubscribe).toHaveBeenCalled()
  })

  it('needs two clicks to unsubscribe', async () => {
    const p = props({ isSubscribed: true })
    renderWithProviders(<ActionsSection {...p} />)
    fireEvent.click(screen.getByText(t('subscribe.unsubscribe')))
    expect(p.onUnsubscribe).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText(t('detail.clickToConfirm')))
    await waitFor(() => { expect(p.onUnsubscribe).toHaveBeenCalledTimes(1) })
    await screen.findByText(t('subscribe.unsubscribe'))
  })

  it('can remove a workshop folder left behind without a subscription, not a backup', () => {
    const of = (source: WallpaperMeta['source']) => props({ meta: { id: '123', title: 'T', type: 'scene', source, localPath: '/lib/123' } as WallpaperMeta })
    const { rerender } = renderWithProviders(<ActionsSection {...of('workshop')} />)
    expect(screen.getByText(t('subscribe.subscribe'))).toBeTruthy()
    expect(screen.getByText(t('subscribe.unsubscribe'))).toBeTruthy()
    rerender(<ActionsSection {...of('backup')} />)
    expect(screen.getByText(t('subscribe.subscribe'))).toBeTruthy()
    expect(screen.queryByText(t('subscribe.unsubscribe'))).toBeNull()
  })

  it('asks again before deleting the next wallpaper the sidebar shows', async () => {
    fake.api.library.deleteLocal.mockResolvedValue({ removed: 1, failed: [] })
    const own = (id: string) =>
      props({ id, workshopId: false, meta: { id, title: id, type: 'scene', source: 'local', localPath: `/lib/${id}` } as WallpaperMeta })
    const { rerender } = renderWithProviders(<ActionsSection {...own('first')} />)
    fireEvent.click(screen.getByText(t('localDelete.action')))
    rerender(<ActionsSection {...own('second')} />)
    fireEvent.click(screen.getByText(t('localDelete.action')))
    expect(fake.api.library.deleteLocal).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText(t('detail.clickToConfirm')))
    await waitFor(() => { expect(fake.api.library.deleteLocal).toHaveBeenCalledWith(['second']) })
  })

  it('has the Steam links for workshop items and the creator profile', () => {
    const p = props({ creatorSteamId: '7656' })
    renderWithProviders(<ActionsSection {...p} />)
    fireEvent.click(screen.getByText(t('menu.openWorkshop')))
    expect(fake.api.shell.openExternal).toHaveBeenCalledWith('steam://url/CommunityFilePage/123')
    fireEvent.click(screen.getByText(t('detail.viewProfile')))
    expect(fake.api.shell.openExternal).toHaveBeenCalledWith('steam://url/SteamIDPage/7656')
    fireEvent.click(screen.getByText(t('detail.comment')))
    expect(fake.api.steam.openWorkshopItem).toHaveBeenCalledWith('123')
  })

  it('has no Steam entries for items that are not on the workshop', () => {
    renderWithProviders(<ActionsSection {...props({ workshopId: false })} />)
    expect(screen.queryByText(t('menu.openWorkshop'))).toBeNull()
    expect(screen.queryByText(t('detail.comment'))).toBeNull()
    expect(screen.queryByText(t('vote.like'))).toBeNull()
  })
})

describe('the vote buttons', () => {
  it('likes and dislikes through Steam', async () => {
    fake.api.steam.vote.mockResolvedValue({ ok: true })
    renderWithProviders(<ActionsSection {...props()} />)
    fireEvent.click(await screen.findByText(t('vote.like')))
    await waitFor(() => { expect(fake.api.steam.vote).toHaveBeenCalledWith('123', true) })
    await screen.findByText(t('vote.liked'))
    fireEvent.click(screen.getByText(t('vote.dislike')))
    await waitFor(() => { expect(fake.api.steam.vote).toHaveBeenCalledWith('123', false) })
  })

  it('shows what Steam says about the item, even when the local list disagrees', async () => {
    fake.api.steam.checkVote.mockResolvedValue({ liked: true, disliked: false })
    renderWithProviders(<ActionsSection {...props()} />)
    await screen.findByText(t('vote.liked'))
    expect((screen.getByText(t('vote.liked')).closest('button') as HTMLButtonElement).disabled).toBe(true)
  })

  it('shows a like that is only kept here and can send it again', async () => {
    fake = installElectronApi({ config: { get: { keepVotes: true } }, steam: { getVotedIds: ['123'], getDislikedIds: [], getFavoriteIds: [], getFavoriteStatus: { failed: {}, checking: [] }, checkVote: NO_VOTE, vote: { ok: true } } })
    renderWithProviders(<ActionsSection {...props()} />)
    fireEvent.click(await screen.findByTitle(t('vote.onlyHere')))
    expect(screen.getByText(t('vote.liked'))).toBeTruthy()
    await waitFor(() => { expect(fake.api.steam.vote).toHaveBeenCalledWith('123', true) })
  })

  it('shows a dislike that is only kept here and can send it again', async () => {
    fake = installElectronApi({ config: { get: { keepVotes: true } }, steam: { getVotedIds: [], getDislikedIds: ['123'], getFavoriteIds: [], getFavoriteStatus: { failed: {}, checking: [] }, checkVote: NO_VOTE, vote: { ok: true } } })
    renderWithProviders(<ActionsSection {...props()} />)
    fireEvent.click(await screen.findByTitle(t('vote.onlyHere')))
    await waitFor(() => { expect(fake.api.steam.vote).toHaveBeenCalledWith('123', false) })
    await waitFor(() => { expect((screen.getByText(t('borders.disliked')).closest('button') as HTMLButtonElement).disabled).toBe(true) })
    expect(screen.queryByTitle(t('vote.onlyHere'))).toBeNull()
  })

  it('believes Steam over the list when votes are not kept', async () => {
    let answer!: (vote: ItemVote) => void
    const checkVote = () => new Promise<ItemVote>((resolve) => { answer = resolve })
    fake = installElectronApi({ config: { get: { keepVotes: false } }, steam: { getVotedIds: ['123'], getDislikedIds: [], getFavoriteIds: [], getFavoriteStatus: { failed: {}, checking: [] }, checkVote } })
    renderWithProviders(<ActionsSection {...props()} />)
    await screen.findByText(t('vote.liked'))
    answer(NO_VOTE)
    expect(await screen.findByText(t('vote.like'))).toBeTruthy()
    expect(screen.queryByTitle(t('vote.onlyHere'))).toBeNull()
  })

  it('cannot vote on an unavailable item', async () => {
    const p = props({ unavailable: true })
    renderWithProviders(<ActionsSection {...p} />)
    const like = (await screen.findByText(t('vote.like'))).closest('button') as HTMLButtonElement
    expect(like.disabled).toBe(true)
    fireEvent.click(like)
    expect(fake.api.steam.vote).not.toHaveBeenCalled()
  })

  it('favorites an item and shows a failed favorite with a retry', async () => {
    fake.api.steam.favorite.mockResolvedValue({ ok: true })
    renderWithProviders(<ActionsSection {...props()} />)
    fireEvent.click(await screen.findByTitle(t('favorite.addToSteam')))
    await waitFor(() => { expect(fake.api.steam.favorite).toHaveBeenCalled() })
    expect(fake.api.steam.favorite).toHaveBeenCalledWith('123', true)
  })

  it('offers a retry when a favorite change failed', async () => {
    fake = installElectronApi({ steam: { getVotedIds: [], getDislikedIds: [], getFavoriteIds: [], getFavoriteStatus: { failed: { '123': { add: true, message: 'Steam said no' } }, checking: [] }, checkVote: NO_VOTE, favorite: { ok: true } } })
    renderWithProviders(<ActionsSection {...props()} />)
    const retry = await screen.findByText(t('detail.tryAgain'))
    expect(document.body.textContent).toContain('Steam said no')
    fireEvent.click(retry)
    await waitFor(() => { expect(fake.api.steam.favorite).toHaveBeenCalledWith('123', true) })
  })

  it('says a favorite is being checked', async () => {
    fake = installElectronApi({ steam: { getVotedIds: [], getDislikedIds: [], getFavoriteIds: [], getFavoriteStatus: { failed: {}, checking: ['123'] }, checkVote: NO_VOTE } })
    renderWithProviders(<ActionsSection {...props()} />)
    expect(await screen.findByText(t('detail.favoriteChecking'))).toBeTruthy()
  })
})
