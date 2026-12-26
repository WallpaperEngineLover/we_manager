// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { WallpaperMeta } from '@shared/types'
import { installElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import { t } from '../../i18n'
import { OwnTagsHost, openOwnTags } from './OwnTagsModal'

const wp = (id: string, tags: string[], contentRating: string) => ({ id, title: id, tags, contentRating }) as WallpaperMeta

function open(...wallpapers: WallpaperMeta[]) {
  const fake = installElectronApi({ library: { editOwnTags: { changed: wallpapers.length, failed: [] } } })
  renderWithProviders(<OwnTagsHost />)
  act(() => { openOwnTags(wallpapers) })
  return fake.api.library.editOwnTags
}
const chip = (name: string) => screen.getByText(name).closest('button')!
const save = () => screen.getByText(t('common.save')).closest('button')!

describe('editing tags of several own wallpapers', () => {
  it('sends only what was changed', async () => {
    const edit = open(wp('a', ['Anime', 'CGI', 'mine'], 'everyone'), wp('b', ['Anime'], 'mature'))
    expect(chip('Anime').getAttribute('aria-pressed')).toBe('true')
    expect(chip('CGI').getAttribute('aria-pressed')).toBe('mixed')
    expect(chip('mine')).toBeTruthy()
    expect(save().disabled).toBe(true)
    fireEvent.click(chip('Anime'))
    fireEvent.click(chip('CGI'))
    fireEvent.click(save())
    await waitFor(() => { expect(edit).toHaveBeenCalledWith(['a', 'b'], { add: ['CGI'], remove: ['Anime'], rating: undefined }) })
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull() })
  })

  it('sets one rating for all', async () => {
    const edit = open(wp('a', [], 'everyone'), wp('b', [], 'mature'))
    fireEvent.change(screen.getByLabelText(t('publish.rating')), { target: { value: 'Mature' } })
    fireEvent.click(save())
    await waitFor(() => { expect(edit).toHaveBeenCalledWith(['a', 'b'], { add: [], remove: [], rating: 'Mature' }) })
  })
})
