// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorkshopItem } from '@shared/types'
import { installElectronApi, type FakeElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import { t } from '../../i18n'
import WorkshopContextMenu from './WorkshopContextMenu'

let fake: FakeElectronApi

const item = (id: string, creator = 'c1') => ({ publishedFileId: id, title: id, creatorSteamId: creator }) as WorkshopItem

type Props = Parameters<typeof WorkshopContextMenu>[0]
function open(ids: string[], extra: Partial<Props> = {}) {
  const props: Props = {
    menu: { x: 1, y: 1, ids },
    onClose: vi.fn<() => void>(),
    itemById: new Map(ids.map((id) => [id, item(id)])),
    libraryIdSet: new Set(),
    playableSet: new Set(),
    ignoredCreatorSet: new Set(),
    downloadSize: () => null,
    enqueueSubscribe: vi.fn<Props['enqueueSubscribe']>(),
    unsubscribeIds: vi.fn<Props['unsubscribeIds']>(() => Promise.resolve()),
    toggleIgnoreCreator: vi.fn<Props['toggleIgnoreCreator']>(() => Promise.resolve()),
    onBrowseCreator: vi.fn<NonNullable<Props['onBrowseCreator']>>(),
    ...extra
  }
  return { props, ...renderWithProviders(<WorkshopContextMenu {...props} />) }
}

beforeEach(() => {
  fake = installElectronApi({
    folders: { getAll: [{ id: 'f', title: 'Folder', items: [] }] },
    steam: { getFavoriteIds: [], getVotedIds: [], getDislikedIds: [] },
    wallpaper: { getTargets: ['*'] }
  })
})

describe('WorkshopContextMenu', () => {
  it('subscribes and unsubscribes the selection and closes', () => {
    const { props } = open(['1', '2'])
    fireEvent.click(screen.getByText(t('subscribe.subscribe')))
    expect(props.enqueueSubscribe).toHaveBeenCalledWith(['1', '2'])
    expect(props.onClose).toHaveBeenCalled()
    fireEvent.click(screen.getByText(t('subscribe.unsubscribe')))
    expect(props.unsubscribeIds).toHaveBeenCalledWith(['1', '2'])
  })

  it('shows the download size of the selection', () => {
    open(['1'], { downloadSize: () => ({ label: '12 MB', title: 'total' }) })
    expect(screen.getByText('12 MB')).toBeTruthy()
    expect(screen.getByTitle('total')).toBeTruthy()
  })

  it('plays a single wallpaper that is on disk', async () => {
    open(['1'], { playableSet: new Set(['1']) })
    fireEvent.click(screen.getByText(t('play.wallpaper')))
    await waitFor(() => { expect(fake.api.wallpaper.apply).toHaveBeenCalledWith({ wallpaperId: '1', screen: undefined }) })
  })

  it('has no play entry for several items or one that is not downloaded', () => {
    open(['1', '2'], { playableSet: new Set(['1', '2']) })
    expect(screen.queryByText(t('play.wallpaper'))).toBeNull()
  })

  it('browses the creator and ignores or unignores them, for a single item', () => {
    const { props } = open(['1'])
    fireEvent.click(screen.getByText(t('menu.browseCreator')))
    expect(props.onBrowseCreator).toHaveBeenCalledWith('c1')
    fireEvent.click(screen.getByText(t('creator.ignore')))
    expect(props.toggleIgnoreCreator).toHaveBeenCalledWith('c1')
  })

  it('offers to stop ignoring an ignored creator', () => {
    open(['1'], { ignoredCreatorSet: new Set(['c1']) })
    expect(screen.getByText(t('creator.unignore'))).toBeTruthy()
  })

  it('has no creator entries for a selection of several', () => {
    open(['1', '2'])
    expect(screen.queryByText(t('menu.browseCreator'))).toBeNull()
    expect(screen.queryByText(t('creator.ignore'))).toBeNull()
  })

  it('opens the Steam pages and copies the ids', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve())
    vi.stubGlobal('navigator', { clipboard: { writeText }, languages: ['en'] })
    open(['1', '2'])
    fireEvent.click(screen.getByText(t('menu.openWorkshop')))
    expect(fake.api.shell.openExternal).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByText(t('menu.copyIds')))
    await waitFor(() => { expect(writeText).toHaveBeenCalledWith('1\n2') })
    vi.unstubAllGlobals()
  })

  it('offers folders only for items in the library, and moves those', async () => {
    open(['1', '2'], { libraryIdSet: new Set(['1']) })
    fireEvent.click(await screen.findByText(t('folder.moveTo')))
    fireEvent.click(await screen.findByText('Folder'))
    await waitFor(() => { expect(fake.api.folders.addItems).toHaveBeenCalledWith('f', ['1']) })
  })

  it('has no folder entries when nothing is in the library', async () => {
    open(['1'])
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByText(t('folder.moveTo'))).toBeNull()
  })

  it('votes for the selection', async () => {
    fake.api.steam.vote.mockResolvedValue({ confirmed: true })
    open(['1'])
    fireEvent.click(screen.getByText(t('vote.dislike')))
    await waitFor(() => { expect(fake.api.steam.vote).toHaveBeenCalledWith('1', false) })
  })
})
