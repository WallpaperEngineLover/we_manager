// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { installElectronApi, type FakeElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import { formTextProblems } from '@shared/workshop-publish'
import { t } from '../../i18n'

const openPublish = vi.fn<(folder: string) => void>()
vi.mock('../workshop/PublishModal', () => ({ openPublish: (folder: string) => { openPublish(folder) } }))

const { NewWallpaperHost } = await import('./NewWallpaperHost')
const { titleFor } = await import('./useNewWallpaperBatch')

const draft = { token: 'tk', fileName: 'sea.png', kind: 'image', suggestedTitle: 'sea', size: 100, width: 10, height: 10, preview: '/cache/p.jpg', defaultLibrary: '/data/wallpapers' }

let fake: FakeElectronApi

function arrange(extra: Record<string, unknown> = {}) {
  fake = installElectronApi({
    newWallpaper: { draft, create: { ok: true, folder: '/data/wallpapers/sea-1' }, choosePreview: '/cache/q.jpg', ...extra }
  })
  fake.api.newWallpaper.pathForFile.mockImplementation(((file: File) => `/home/u/${file.name}`) as never)
}

function drag(type: string, files: string[], target: Element | Window = document.body) {
  const dataTransfer = { types: ['Files'], files: files.map((name) => new File(['x'], name)), dropEffect: 'none' }
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.assign(event, { dataTransfer, relatedTarget: null })
  act(() => { target.dispatchEvent(event) })
}

beforeEach(() => {
  localStorage.clear()
  openPublish.mockReset()
  arrange()
})

describe('dropping files on the window', () => {
  it('shows where to drop and opens the form for a picture', async () => {
    renderWithProviders(<NewWallpaperHost />)
    drag('dragover', ['sea.png'])
    expect(document.body.textContent).toContain(t('create.dropHere'))
    drag('drop', ['sea.png'])
    expect(await screen.findByDisplayValue('sea')).toBeTruthy()
    expect(fake.api.newWallpaper.draft).toHaveBeenCalledWith('/home/u/sea.png')
    expect(document.body.textContent).not.toContain(t('create.dropHere'))
  })

  it('refuses other files and leaves drags that started in the page alone', () => {
    renderWithProviders(<NewWallpaperHost />)
    drag('drop', ['notes.txt'])
    drag('dragstart', [])
    drag('dragover', ['card.png'])
    drag('drop', ['card.png'])
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(fake.api.newWallpaper.draft).not.toHaveBeenCalled()
  })

  it('queues several files', async () => {
    renderWithProviders(<NewWallpaperHost />)
    drag('drop', ['a.png', 'b.mp4'])
    await screen.findByDisplayValue('sea')
    expect(document.body.textContent).toContain(t('create.waiting', { count: 1 }))
    fireEvent.click(screen.getByText(t('create.skip')))
    await waitFor(() => { expect(fake.api.newWallpaper.draft).toHaveBeenCalledWith('/home/u/b.mp4') })
    expect(fake.api.newWallpaper.discard).toHaveBeenCalledWith('tk')
  })
})

async function open() {
  renderWithProviders(<NewWallpaperHost />)
  drag('drop', ['sea.png'])
  await screen.findByDisplayValue('sea')
}

const addButton = () => screen.getByText(t('create.add')).closest('button')!

function chooseLibrary(path = '/data/wallpapers') {
  fireEvent.change(screen.getByLabelText(t('create.library')), { target: { value: path } })
}

describe('the form', () => {
  it('waits for a library folder to be chosen and remembers it', async () => {
    fake.api.config.get.mockImplementation((async () => ({ extraLibraries: [{ path: '/mnt/disk', name: 'Disk' }] })) as never)
    renderWithProviders(<NewWallpaperHost />)
    drag('drop', ['a.png', 'b.png'])
    await screen.findByText('Disk')
    await screen.findByDisplayValue('sea')
    expect(addButton().disabled).toBe(true)
    chooseLibrary('/mnt/disk')
    expect(addButton().disabled).toBe(false)
    fireEvent.click(screen.getByText(t('create.skip')))
    await waitFor(() => { expect(fake.api.newWallpaper.draft).toHaveBeenCalledWith('/home/u/b.png') })
    await screen.findByDisplayValue('sea')
    await waitFor(() => { expect(addButton().disabled).toBe(false) })
    fireEvent.click(addButton())
    await screen.findByText(t('create.done'))
    expect(fake.api.newWallpaper.create).toHaveBeenCalledWith(expect.objectContaining({ libraryPath: '/mnt/disk' }))
  })

  it('sends what was filled in and then offers the upload', async () => {
    await open()
    fireEvent.change(screen.getByDisplayValue('sea'), { target: { value: 'The sea' } })
    fireEvent.click(screen.getByText('Anime'))
    chooseLibrary()
    fireEvent.click(addButton())
    await screen.findByText(t('create.done'))
    expect(fake.api.newWallpaper.create).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'tk', title: 'The sea', genres: ['Anime'], rating: 'Everyone', libraryPath: '/data/wallpapers' })
    )
    fireEvent.click(screen.getByText(t('publish.action')))
    expect(openPublish).toHaveBeenCalledWith('/data/wallpapers/sea-1')
  })

  it('takes a picture dropped on the preview as the preview, not as another wallpaper', async () => {
    await open()
    drag('drop', ['thumb.png'], screen.getByTestId('preview-drop'))
    await waitFor(() => { expect(fake.api.newWallpaper.choosePreview).toHaveBeenCalledWith('tk', '/home/u/thumb.png') })
    expect(document.body.textContent).not.toContain(t('create.waiting', { count: 1 }))
  })

  it('cannot add without a preview or a title, and shows why creating failed', async () => {
    arrange({ draft: { ...draft, preview: null } })
    await open()
    chooseLibrary()
    const add = addButton()
    expect(add.disabled).toBe(true)
    arrange({ create: { ok: false, error: 'disk full' } })
    fireEvent.click(screen.getByText(t('thumb.choose')))
    await waitFor(() => { expect(add.disabled).toBe(false) })
    const title = screen.getByDisplayValue('sea')
    fireEvent.change(title, { target: { value: ' ' } })
    expect(add.disabled).toBe(true)
    fireEvent.change(title, { target: { value: 'x' } })
    fireEvent.click(add)
    expect((await screen.findByRole('alert')).textContent).toBe('disk full')
  })
})

describe('adding all waiting files', () => {
  const addAll = (count: number) => screen.getByText(t('create.addAll', { count })).closest('button')!

  async function openThree() {
    fake.api.newWallpaper.draft.mockImplementation((async (path: string) => {
      const fileName = path.split('/').at(-1)!
      return { ...draft, token: `tk-${fileName}`, fileName, suggestedTitle: fileName.split('.')[0], preview: fileName === 'b.mp4' ? null : draft.preview }
    }) as never)
    renderWithProviders(<NewWallpaperHost />)
    drag('drop', ['a.png', 'b.mp4', 'c.png'])
    await screen.findByDisplayValue('a')
    fireEvent.click(screen.getByText('Anime'))
    chooseLibrary()
  }

  it('uses the tags of the first form and the names of the files, and lists what failed', async () => {
    fake.api.newWallpaper.create.mockImplementation((async ({ token }: { token: string }) =>
      token === 'tk-b.mp4' ? { ok: false, error: 'no preview' } : { ok: true, folder: '/f' }) as never)
    await openThree()
    fireEvent.change(screen.getByDisplayValue('a'), { target: { value: 'First' } })
    fireEvent.click(addAll(3))
    await screen.findByText(t('create.batchRest'))
    expect(document.body.textContent).toContain(t('create.batchAdded', { added: 2, total: 3 }))
    expect(document.body.textContent).toContain('b.mp4: no preview')
    const sent = fake.api.newWallpaper.create.mock.calls.map(([request]) => request as unknown as Record<string, unknown>)
    expect(sent.map((r) => r.title)).toEqual(['First', 'b', 'c'])
    expect(sent.every((r) => (r.genres as string[])[0] === 'Anime' && r.libraryPath === '/data/wallpapers')).toBe(true)
    expect(fake.api.newWallpaper.discard).toHaveBeenCalledWith('tk-b.mp4')

    fireEvent.click(screen.getByText(t('create.batchRest')))
    expect(await screen.findByDisplayValue('b')).toBeTruthy()
  })

  it('stays on the form when the first file cannot be added', async () => {
    arrange({ create: { ok: false, error: 'disk full' } })
    await openThree()
    fireEvent.click(addAll(3))
    expect((await screen.findByRole('alert')).textContent).toBe('disk full')
    expect(fake.api.newWallpaper.create).toHaveBeenCalledOnce()
    expect(screen.getByDisplayValue('a')).toBeTruthy()
  })

  it('stops after the file it is on and offers the rest', async () => {
    let finish: (result: unknown) => void = () => {}
    await openThree()
    fake.api.newWallpaper.create.mockResolvedValueOnce({ ok: true, folder: '/f' } as never)
    fake.api.newWallpaper.create.mockImplementationOnce((() => new Promise((resolve) => { finish = resolve })) as never)
    fireEvent.click(addAll(3))
    fireEvent.click(await screen.findByText(t('create.batchStop')))
    await waitFor(() => { expect(fake.api.newWallpaper.create).toHaveBeenCalledTimes(2) })
    await act(async () => { finish({ ok: true, folder: '/f' }) })
    fireEvent.click(await screen.findByText(t('create.batchRest')))
    expect(await screen.findByDisplayValue('c')).toBeTruthy()
    expect(fake.api.newWallpaper.create).toHaveBeenCalledTimes(2)
  })
})

describe('titles from file names', () => {
  it('fall back to the file name and are cut to what the Workshop takes', () => {
    expect(titleFor({ suggestedTitle: '', fileName: '.mp4' })).toBe('.mp4')
    const long = titleFor({ suggestedTitle: 'ж'.repeat(200), fileName: 'x' })
    expect(formTextProblems(long, '')).toEqual([])
    expect(long.length).toBeGreaterThan(50)
  })
})
