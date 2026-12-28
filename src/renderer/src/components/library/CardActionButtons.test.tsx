// @vitest-environment jsdom
import { screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import type { WallpaperMeta } from '@shared/types'
import { installElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import { t } from '../../i18n'
import CardActionButtons from './CardActionButtons'

type Props = Parameters<typeof CardActionButtons>[0]

function show(source: WallpaperMeta['source'], id = '123') {
  const wallpaper = { id, title: 'T', type: 'scene', source, tags: [], localPath: '/lib/123' } as unknown as WallpaperMeta
  const card = { unsubState: 'idle', setError: vi.fn<() => void>() } as unknown as Props['card']
  renderWithProviders(
    <CardActionButtons wallpaper={wallpaper} steam={{ isLiked: false } as Props['steam']} compact={false} card={card} currentPlaylistId={null} isInCurrentPlaylist={false} />
  )
}

beforeEach(() => { installElectronApi({}) })

it.each([
  ['workshop', true, false],
  ['local', false, true],
  ['backup', false, false]
] as const)('a %s wallpaper: unsubscribe %s, delete %s', (source, unsubscribe, remove) => {
  show(source)
  expect(!!screen.queryByText(t('subscribe.unsubShort'))).toBe(unsubscribe)
  expect(!!screen.queryByText(t('common.delete'))).toBe(remove)
})

it('offers no vote and no Steam page for a wallpaper that is not on the Workshop', () => {
  show('local', 'my-video')
  const [like, steam] = screen.getAllByTitle(t('vote.notOnWorkshop')) as HTMLButtonElement[]
  expect(like.textContent).toBe(t('vote.like'))
  expect([like.disabled, steam.disabled]).toEqual([true, true])
})
