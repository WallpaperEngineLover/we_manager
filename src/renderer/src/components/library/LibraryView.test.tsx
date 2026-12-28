// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { WallpaperMeta } from '@shared/types'
import { DEFAULT_CARD_BADGES } from '@shared/cardBadges'
import { DEFAULT_CARD_BORDERS } from '@shared/cardBorders'
import { installElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import { t } from '../../i18n'
import LibraryView from './LibraryView'

const wallpapers = Array.from({ length: 51 }, (_, i) => ({
  id: String(1000 + i), title: `Sea ${i}`, type: 'scene', source: 'workshop', subscribed: true, localPath: `/w/${1000 + i}`,
  tags: [], categories: [], appliedCount: 0, createdAt: 0, updatedAt: 0
}) as unknown as WallpaperMeta)
const card = (id: string) => document.querySelector(`[data-wallpaper-id="${id}"]`)!

beforeAll(() => {
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  Element.prototype.scrollTo = () => {}
})

describe('a selection over two pages', () => {
  it('is backed up and unsubscribed as a whole', async () => {
    const fake = installElectronApi({
      library: { getAll: wallpapers, distinctTags: [] },
      config: { get: { cardBadges: DEFAULT_CARD_BADGES, cardBorders: DEFAULT_CARD_BORDERS, extraLibraries: [], splitScreens: {}, backupPath: '/backup' } },
      backup: { selection: { backedUp: 2, alreadyBackedUp: 0, failed: 0, unsubscribed: 0 } },
      folders: { getAll: [] },
      playlist: { getAll: [], getState: [] },
      steam: { getVotedIds: [], getDislikedIds: [], getFavoriteIds: [], unsubscribe: { ok: true } },
      wallpaper: { getAssignments: [], getDisplayTargets: ['*'], displayTargets: ['*'] },
      lwe: { status: { installed: true } }
    })
    renderWithProviders(<LibraryView />)
    await waitFor(() => { expect(card('1000')).toBeTruthy() })
    fireEvent.click(card('1000'), { ctrlKey: true })
    fireEvent.click(screen.getAllByText(t('common.next'))[0])
    await waitFor(() => { expect(card('1050')).toBeTruthy() })
    fireEvent.click(card('1050'), { ctrlKey: true })
    fireEvent.click(screen.getByText(t('library.backupSelection')))
    await waitFor(() => { expect(fake.api.backup.selection).toHaveBeenCalledWith(['1000', '1050']) })
    fireEvent.contextMenu(card('1050'))
    fireEvent.click(await screen.findByText(t('subscribe.unsubscribe')))
    await waitFor(() => { expect(fake.api.steam.unsubscribe.mock.calls.map(([id]) => id)).toEqual(['1000', '1050']) })
  })
})

describe('typing a search', () => {
  it('filters what is loaded, without asking main again or emptying the grid', async () => {
    const fake = installElectronApi({
      library: { getAll: wallpapers.slice(0, 50), distinctTags: [] },
      config: { get: { cardBadges: DEFAULT_CARD_BADGES, cardBorders: DEFAULT_CARD_BORDERS, extraLibraries: [], splitScreens: {} } },
      folders: { getAll: [] },
      playlist: { getAll: [], getState: [] },
      steam: { getVotedIds: [], getDislikedIds: [], getFavoriteIds: [] },
      wallpaper: { getAssignments: [], getTargets: ['*'] },
      lwe: { status: { installed: true } }
    })
    renderWithProviders(<LibraryView />)
    await waitFor(() => { expect(card('1000')).toBeTruthy() })
    const box = screen.getByPlaceholderText(t('picker.search'))
    for (const text of ['s', 'sea', 'sea 1']) {
      fireEvent.change(box, { target: { value: text } })
      expect(card('1010')).toBeTruthy()
    }
    expect(card('1000')).toBeNull()
    fireEvent.change(box, { target: { value: '1023' } })
    expect(card('1023')).toBeTruthy()
    expect(document.querySelectorAll('[data-wallpaper-id]')).toHaveLength(1)
    fireEvent.change(box, { target: { value: '' } })
    expect(document.querySelectorAll('[data-wallpaper-id]')).toHaveLength(50)
    expect(fake.api.library.getAll).toHaveBeenCalledTimes(1)
  })
})

describe('a double click', () => {
  function setup(changes: Partial<WallpaperMeta> = {}) {
    const fake = installElectronApi({
      library: { getAll: wallpapers.slice(0, 10).map((w) => ({ ...w, ...changes })), distinctTags: [] },
      config: { get: { cardBadges: DEFAULT_CARD_BADGES, cardBorders: DEFAULT_CARD_BORDERS, extraLibraries: [], splitScreens: {} } },
      folders: { getAll: [] },
      playlist: { getAll: [], getState: [] },
      steam: { getVotedIds: [], getDislikedIds: [], getFavoriteIds: [] },
      wallpaper: { getAssignments: [], getTargets: ['*'], getDisplayTargets: ['*'], displayTargets: ['*'], apply: { ok: true } },
      lwe: { status: { installed: true } }
    })
    renderWithProviders(<LibraryView />)
    return fake
  }
  const at = { clientX: 300, clientY: 200 }

  it('plays the card of the first click, whatever moved under the pointer', async () => {
    const fake = setup()
    await waitFor(() => { expect(card('1003')).toBeTruthy() })
    fireEvent.click(card('1003'), at)
    fireEvent.click(card('1004'), at)
    await waitFor(() => { expect(fake.api.wallpaper.apply.mock.calls.map(([request]) => request.wallpaperId)).toEqual(['1003']) })
  })

  it('is no second click elsewhere, with a key held or on a wallpaper that cannot play', async () => {
    const fake = setup()
    await waitFor(() => { expect(card('1003')).toBeTruthy() })
    fireEvent.click(card('1003'), at)
    fireEvent.click(card('1004'), { clientX: 500, clientY: 200 })
    fireEvent.click(card('1004'), { clientX: 500, clientY: 200, ctrlKey: true })
    cleanup()
    const blocked = setup({ downloading: true })
    await waitFor(() => { expect(card('1003')).toBeTruthy() })
    fireEvent.click(card('1003'), at)
    fireEvent.click(card('1003'), at)
    await new Promise((resolve) => { setTimeout(resolve, 50) })
    expect(fake.api.wallpaper.apply).not.toHaveBeenCalled()
    expect(blocked.api.wallpaper.apply).not.toHaveBeenCalled()
  })
})

describe('what is shown', () => {
  async function setup(list: WallpaperMeta[], folders: unknown[] = []) {
    const fake = installElectronApi({
      library: { getAll: () => [...list], distinctTags: [] },
      config: { get: { cardBadges: DEFAULT_CARD_BADGES, cardBorders: DEFAULT_CARD_BORDERS, extraLibraries: [], splitScreens: {} } },
      folders: { getAll: folders },
      playlist: { getAll: [{ id: 'pl', items: [] }], getState: [{ screen: '*', playlistId: 'pl', isPlaying: true }] },
      steam: { getVotedIds: [], getDislikedIds: [], getFavoriteIds: [], vote: { ok: true } },
      wallpaper: { getAssignments: [], getTargets: ['*'] },
      lwe: { status: { installed: true } }
    })
    const view = renderWithProviders(<LibraryView />)
    await waitFor(() => { expect(fake.api.folders.getAll).toHaveBeenCalled() })
    return { fake, ...view }
  }
  const search = (value: string) => { fireEvent.change(screen.getByPlaceholderText(t('picker.search')), { target: { value } }) }

  it('is all a selection acts on, and comes back with the filter gone', async () => {
    const list = wallpapers.slice(0, 3)
    const { fake, client } = await setup(list)
    await waitFor(() => { expect(card('1000')).toBeTruthy() })
    for (const id of ['1000', '1001', '1002']) fireEvent.click(card(id), { ctrlKey: true })
    search('sea 0')
    fireEvent.contextMenu(card('1000'))
    fireEvent.click(await screen.findByText(t('vote.dislike')))
    await waitFor(() => { expect(fake.api.steam.vote.mock.calls).toEqual([['1000', false]]) })
    search('')
    expect(screen.getByText(t('library.countSelected', { selected: 3, count: 3 }))).toBeTruthy()
    list.splice(1, 1)
    await client.invalidateQueries({ queryKey: ['library'] })
    await waitFor(() => { expect(card('1001')).toBeNull() })
    fireEvent.keyDown(window, { key: '+' })
    await waitFor(() => { expect(fake.api.playlist.addItems).toHaveBeenCalledWith('pl', ['1000', '1002']) })
  })

  it('keeps the details open when the wallpaper moves to another page', async () => {
    const { client } = await setup([...wallpapers])
    await waitFor(() => { expect(card('1000')).toBeTruthy() })
    fireEvent.click(card('1000'))
    await waitFor(() => { expect(screen.getAllByText('Sea 0').length).toBeGreaterThan(1) })
    client.setQueriesData<WallpaperMeta[]>({ predicate: ({ queryKey }) => typeof queryKey[1] === 'object' }, (old) => old && [...old.slice(1), old[0]])
    await waitFor(() => { expect(card('1000')).toBeNull() })
    expect(screen.getByText('Sea 0')).toBeTruthy()
  })

  it('is called empty only when the library is', async () => {
    const list = [wallpapers[0]]
    const first = await setup(list, [{ id: 'f', title: 'Seas', items: ['1000'] }])
    await screen.findAllByText('Seas')
    expect(screen.queryByText(t('library.empty'))).toBeNull()
    search('zzz')
    expect(screen.getByText(t('library.noMatches'))).toBeTruthy()
    search('')
    first.unmount()
    await setup([])
    expect(await screen.findByText(t('library.empty'))).toBeTruthy()
  })

  it('has the name field on the folder tile while the folder panel is hidden', async () => {
    const { fake } = await setup([wallpapers[0]], [{ id: 'f', title: 'Seas', items: [] }])
    await screen.findAllByText('Seas')
    fireEvent.click(screen.getAllByText(t('library.folders'))[0])
    fireEvent.contextMenu(screen.getByText('Seas'))
    fireEvent.click(screen.getByText(t('common.rename')))
    const field = screen.getByDisplayValue('Seas')
    fireEvent.change(field, { target: { value: 'Oceans' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    await waitFor(() => { expect(fake.api.folders.rename).toHaveBeenCalledWith('f', 'Oceans') })
  })
})
