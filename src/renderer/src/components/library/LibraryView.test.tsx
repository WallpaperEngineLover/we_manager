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
      config: { get: { cardBadges: DEFAULT_CARD_BADGES, cardBorders: DEFAULT_CARD_BORDERS, extraLibraries: [], splitScreens: {}, isBackupConfigured: true } },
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
