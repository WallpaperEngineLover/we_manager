// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { expect, it } from 'vitest'
import { installElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import { t } from '../../i18n'
import { PublishHost, openPublish } from './PublishModal'

const draft = { title: 'Sea', description: '', type: 'Video', rating: 'Everyone', genres: ['Nature'], resolution: '1920 x 1080', features: [], file: 'a.mp4', preview: 'p.jpg', totalSize: 1 }

it('shows who may see the item once Steam answers after a failed upload', async () => {
  const found = { folder: '/w', tags: [], problems: [], canPublish: true, draft: { ...draft, workshopId: '5' } }
  let looks = 0
  const fake = installElectronApi({
    workshop: {
      inspectPublish: () => (looks++ === 0 ? { ...found, idOwner: null } : { ...found, idOwner: 'own', visibility: 'public' }),
      publish: { ok: false, error: 'timeout' }
    }
  })
  renderWithProviders(<PublishHost />)
  act(() => { openPublish('/w') })
  await screen.findByDisplayValue('Sea')
  const select = screen.getByText(t('publish.vPublic')).closest('select')!
  expect(select.value).toBe('')
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(screen.getByText(t('publish.start')))
  await waitFor(() => { expect(select.value).toBe('public') })
  expect(fake.api.workshop.publish).toHaveBeenCalledTimes(1)
})

it.each([
  ['the own item as it is', { idOwner: 'own', visibility: 'public', draft: { ...draft, workshopId: '5' } }, 'public', 'public'],
  ['an item Steam said nothing about', { idOwner: null, draft: { ...draft, workshopId: '5' } }, '', undefined],
  ['a new item', { idOwner: null, draft }, 'private', 'private']
])('starts with the visibility of %s', async (_name, found, shown, sent) => {
  const fake = installElectronApi({
    workshop: { inspectPublish: { folder: '/w', tags: [], problems: [], canPublish: true, ...found }, publish: { ok: true, itemId: '5' } }
  })
  renderWithProviders(<PublishHost />)
  act(() => { openPublish('/w') })
  await screen.findByDisplayValue('Sea')
  const select = screen.getByText(t('publish.vPublic')).closest('select')!
  expect(select.value).toBe(shown)
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(screen.getByText(t('publish.start')))
  await waitFor(() => { expect(fake.api.workshop.publish).toHaveBeenCalled() })
  expect((fake.api.workshop.publish.mock.calls as unknown as [{ visibility?: string }][])[0][0].visibility).toBe(sent)
})

const folderFound = (folder: string, extra: object = {}) => ({ folder, tags: [], problems: [], canPublish: true, idOwner: null, draft: { ...draft, title: `Title ${folder}` }, ...extra })
const startButton = () => screen.getByText(t('publish.start')).closest('button')!

it('looks at the same folder again when it is handed over again', async () => {
  let ready = false
  installElectronApi({ workshop: { inspectPublish: (folder: string) => folderFound(folder, { canPublish: ready }) } })
  renderWithProviders(<PublishHost />)
  act(() => { openPublish('/a') })
  await screen.findByDisplayValue('Title /a')
  fireEvent.click(screen.getByRole('checkbox'))
  expect(startButton().disabled).toBe(true)
  ready = true
  act(() => { openPublish('/a') })
  await screen.findByDisplayValue('Title /a')
  fireEvent.click(screen.getByRole('checkbox'))
  expect(startButton().disabled).toBe(false)
})

it('keeps a folder that arrives during an upload until the window is closed', async () => {
  let finish!: (result: unknown) => void
  const fake = installElectronApi({
    workshop: { inspectPublish: (folder: string) => folderFound(folder), publish: () => new Promise((r) => { finish = r }) }
  })
  renderWithProviders(<PublishHost />)
  act(() => { openPublish('/a') })
  await screen.findByDisplayValue('Title /a')
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(startButton())
  await waitFor(() => { expect(fake.api.workshop.publish).toHaveBeenCalled() })
  act(() => { openPublish('/b') })
  await act(async () => { finish({ ok: false, error: 'timeout' }) })
  expect(screen.getByDisplayValue('Title /a')).toBeTruthy()
  expect(fake.api.workshop.inspectPublish).not.toHaveBeenCalledWith('/b')
  fireEvent.click(screen.getByText(t('common.close')))
  await screen.findByDisplayValue('Title /b')
  fireEvent.click(screen.getByText(t('common.close')))
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('starts over for another folder, and a late look at the first one changes nothing', async () => {
  let late: ((found: unknown) => void) | undefined
  let looksAtA = 0
  installElectronApi({
    workshop: {
      inspectPublish: (folder: string) => (folder === '/a' && looksAtA++ > 0 ? new Promise((r) => { late = r }) : folderFound(folder)),
      publish: { ok: false, error: 'timeout' },
      pickPublishFolder: '/b'
    }
  })
  renderWithProviders(<PublishHost />)
  act(() => { openPublish('/a') })
  await screen.findByDisplayValue('Title /a')
  fireEvent.change(screen.getByLabelText(t('publish.changeNote')), { target: { value: 'Fixed the clock' } })
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(startButton())
  await waitFor(() => { expect(late).toBeTruthy() })
  fireEvent.click(screen.getByText(t('publish.choose')))
  await screen.findByDisplayValue('Title /b')
  await act(async () => { late!(folderFound('/a')) })
  expect(screen.getByText('/b')).toBeTruthy()
  expect(screen.queryByDisplayValue('Fixed the clock')).toBeNull()
  expect(screen.getByRole<HTMLInputElement>('checkbox').checked).toBe(false)
})
