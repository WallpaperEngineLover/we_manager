// @vitest-environment jsdom
import type { ComponentProps } from 'react'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorkshopItem } from '@shared/types'
import { normalizeCardBorders } from '@shared/cardBorders'
import { installElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import { t } from '../../i18n'
import WorkshopCard from './WorkshopCard'

const item = { publishedFileId: '55', title: 'Forest', previewUrl: 'https://x/p.png', subscriptions: 1234, fileSize: 5 * 1024 * 1024, isSubscribed: false, creatorSteamId: '1' } as WorkshopItem

type Props = ComponentProps<typeof WorkshopCard>
function props(extra: Partial<Props> = {}): Props {
  return {
    item,
    selected: false,
    isDetailOpen: false,
    ignored: false,
    steam: { isLiked: false, isDisliked: false, isFavorite: false, isDownloaded: false } as never,
    borders: normalizeCardBorders(null),
    canPlay: false,
    lweInstalled: true,
    previewSize: 'normal',
    onSelect: vi.fn<Props['onSelect']>(),
    onContextMenu: vi.fn<Props['onContextMenu']>(),
    onPlay: vi.fn<Props['onPlay']>(() => Promise.resolve()),
    onSubscribe: vi.fn<Props['onSubscribe']>(),
    ...extra
  }
}

beforeEach(() => { installElectronApi({ steam: { getVotedIds: [], getDislikedIds: [], getFavoriteIds: [] }, config: { get: { appearance: {} } } }) })

describe('WorkshopCard', () => {
  it('shows the title, subscribers and size', () => {
    renderWithProviders(<WorkshopCard {...props()} />)
    expect(screen.getByText('Forest')).toBeTruthy()
    expect(document.body.textContent).toContain('5 MB')
    expect(document.body.textContent).toContain('1')
  })

  it('leaves the size and the stats off tiny cards', () => {
    renderWithProviders(<WorkshopCard {...props({ previewSize: 'small' })} />)
    expect(document.body.textContent).not.toContain('5 MB')
  })

  it('subscribes without selecting the card', () => {
    const p = props()
    renderWithProviders(<WorkshopCard {...p} />)
    const subscribe = [...document.querySelectorAll('button')].find((b) => b.className.includes('group-hover:opacity-100'))!
    fireEvent.click(subscribe)
    expect(p.onSubscribe).toHaveBeenCalledExactlyOnceWith('55')
    expect(p.onSelect).not.toHaveBeenCalled()
  })

  it('selects and opens the menu', () => {
    const p = props()
    const { container } = renderWithProviders(<WorkshopCard {...p} />)
    const card = container.querySelector('[data-workshop-id]') as HTMLElement
    expect(card.getAttribute('data-workshop-id')).toBe('55')
    fireEvent.click(card)
    fireEvent.contextMenu(card)
    expect(p.onSelect).toHaveBeenCalledWith('55', expect.anything())
    expect(p.onContextMenu).toHaveBeenCalledWith(expect.anything(), '55')
  })

  it.each([
    ['an item already subscribed', { item: { ...item, isSubscribed: true } }, 'subscribe.subscribed'],
    ['one that is waiting', { subscribeState: 'queued' as const }, 'subscribe.queued'],
    ['one being subscribed', { subscribeState: 'subscribing' as const }, 'subscribe.subscribing'],
    ['one downloaded after subscribing', { subscribeState: 'done' as const }, 'subscribe.subscribed']
  ])('shows the state of %s', (_name, extra, title) => {
    renderWithProviders(<WorkshopCard {...props(extra)} />)
    expect(screen.getAllByTitle(t(title as never)).length).toBeGreaterThan(0)
  })

  it('lets a failed subscribe be tried again', () => {
    const p = props({ subscribeState: 'subscribe-error' })
    renderWithProviders(<WorkshopCard {...p} />)
    fireEvent.click(screen.getByTitle(t('subscribe.failedRetry')))
    expect(p.onSubscribe).toHaveBeenCalled()
  })

  it('shows a download in progress and lets a failed download be retried', () => {
    const { unmount } = renderWithProviders(<WorkshopCard {...props({ subscribeState: 'downloading', downloadPercentage: 42 })} />)
    expect(screen.getByTitle(t('subscribe.downloadingPercent', { percent: 42 }))).toBeTruthy()
    unmount()
    const p = props({ subscribeState: 'download-error' })
    renderWithProviders(<WorkshopCard {...p} />)
    fireEvent.click(screen.getByTitle(t('subscribe.downloadFailedRetry')))
    expect(p.onSubscribe).toHaveBeenCalled()
  })

  it('shows a queued download', () => {
    renderWithProviders(<WorkshopCard {...props({ subscribeState: 'download-queued' })} />)
    expect(screen.getByTitle(t('subscribe.queuedDownload'))).toBeTruthy()
  })

  it('plays only when allowed, and is busy while it starts', async () => {
    let finish!: () => void
    const p = props({ canPlay: true, onPlay: vi.fn<Props['onPlay']>(() => new Promise<void>((r) => { finish = r })) })
    renderWithProviders(<WorkshopCard {...p} />)
    const play = screen.getByTitle(t('play.wallpaper')) as HTMLButtonElement
    fireEvent.click(play)
    fireEvent.click(play)
    expect(p.onPlay).toHaveBeenCalledExactlyOnceWith('55')
    await waitFor(() => { expect(play.disabled).toBe(true) })
    finish()
    await waitFor(() => { expect(play.disabled).toBe(false) })
  })

  it('cannot play without the engine', () => {
    renderWithProviders(<WorkshopCard {...props({ canPlay: true, lweInstalled: false })} />)
    expect((screen.getByTitle(t('play.installFirst')) as HTMLButtonElement).disabled).toBe(true)
  })

  it('marks an ignored creator', () => {
    renderWithProviders(<WorkshopCard {...props({ ignored: true })} />)
    expect(screen.getByText(t('workshop.ignored'))).toBeTruthy()
  })

  it('marks a waiting and a failed download in list mode too', () => {
    const { unmount } = renderWithProviders(<WorkshopCard {...props({ previewSize: 'list', subscribeState: 'download-queued' })} />)
    expect(screen.getByTitle(t('subscribe.queuedDownload'))).toBeTruthy()
    unmount()
    const p = props({ previewSize: 'list', subscribeState: 'download-error' })
    renderWithProviders(<WorkshopCard {...p} />)
    fireEvent.click(screen.getByTitle(t('subscribe.downloadFailedRetry')))
    expect(p.onSubscribe).toHaveBeenCalledTimes(1)
    expect(p.onSelect).not.toHaveBeenCalled()
  })

  it('shows a row in list mode', () => {
    renderWithProviders(<WorkshopCard {...props({ previewSize: 'list', ignored: true, subscribeState: 'downloading', downloadPercentage: 10 })} />)
    expect(document.body.textContent).toContain(t('workshop.ignored'))
    expect(screen.getByText('Forest')).toBeTruthy()
  })
})
