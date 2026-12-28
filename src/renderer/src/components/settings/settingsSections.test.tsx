// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { installElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import { t } from '../../i18n'
import AppRuleSettings from './AppRuleSettings'
import FontSettings from './FontSettings'
import FpsOptionsSection from './FpsOptionsSection'
import LibraryFoldersSettings from './LibraryFoldersSettings'
import ProfileSettings from './ProfileSettings'
import WorkshopAcfSettings from './WorkshopAcfSettings'
import { useFpsSettings } from './useFpsSettings'

function FpsSection() {
  return <FpsOptionsSection fpsSettings={useFpsSettings()} />
}

describe('settings sections', () => {
  it('saves a profile once for a double click', async () => {
    let finish!: () => void
    const { api } = installElectronApi({ profiles: { getAll: [], capture: () => new Promise<void>((resolve) => { finish = resolve }) } })
    renderWithProviders(<ProfileSettings />)
    const name = screen.getByPlaceholderText<HTMLInputElement>(t('profiles.namePlaceholder'))
    fireEvent.change(name, { target: { value: 'Work' } })
    fireEvent.click(screen.getByText(t('profiles.saveCurrent')))
    fireEvent.click(screen.getByText(t('profiles.saveCurrent')))
    fireEvent.keyDown(name, { key: 'Enter' })
    expect(api.profiles.capture).toHaveBeenCalledTimes(1)
    await act(async () => { finish() })
    expect(name.value).toBe('')
  })

  it('takes stale entries off the page that are gone by the time they are to be removed', async () => {
    const { api } = installElectronApi({
      workshopAcf: { check: { status: 'ok', listed: 9, stale: [{ id: '123', title: null }], error: null }, clear: { status: 'nothing', removed: 0, backup: null, error: null } }
    })
    renderWithProviders(<WorkshopAcfSettings />)
    fireEvent.click(screen.getByText(t('workshopAcf.check')))
    fireEvent.click(await screen.findByText(t('workshopAcf.clear')))
    await screen.findByText(t('workshopAcf.nothing'))
    expect(api.workshopAcf.clear).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('123')).toBeNull()
    expect(screen.queryByText(t('workshopAcf.clear'))).toBeNull()
  })

  it('reads the playlists again after a library is removed, the scan takes its wallpapers out', async () => {
    const { api } = installElectronApi({
      config: { get: { extraLibraries: [{ path: '/mnt/walls', name: 'Walls' }] } },
      library: { scan: { imported: 0, removed: 30 } }
    })
    const { client } = renderWithProviders(<LibraryFoldersSettings />)
    for (const key of ['playlists', 'folders']) client.setQueryData([key], [])
    fireEvent.click(await screen.findByTitle(t('folders.remove')))
    await waitFor(() => { expect(api.library.scan).toHaveBeenCalled() })
    await waitFor(() => { expect(client.getQueryState(['playlists'])?.isInvalidated).toBe(true) })
    expect(client.getQueryState(['folders'])?.isInvalidated).toBe(true)
  })

  it('says why a font stays', async () => {
    const { api } = installElectronApi({ fonts: { list: [{ name: 'A.ttf', size: 1 }] } })
    api.fonts.remove.mockRejectedValueOnce(new Error("Error invoking remote method 'fonts:remove': Error: EACCES"))
    renderWithProviders(<FontSettings />)
    fireEvent.click(await screen.findByTitle(t('fonts.remove')))
    expect(await screen.findByText('EACCES')).toBeTruthy()
  })

  it('says what is allowed when a number is refused', async () => {
    installElectronApi({ config: { get: { defaultFps: 60 } } })
    renderWithProviders(<FpsSection />)
    const field = await screen.findByDisplayValue('60')
    fireEvent.change(field, { target: { value: '0' } })
    fireEvent.click(screen.getByText(t('common.save')))
    expect(await screen.findByText(t('settings.numberMin', { min: 1 }))).toBeTruthy()
    fireEvent.change(field, { target: { value: '30' } })
    expect(screen.queryByText(t('settings.numberMin', { min: 1 }))).toBeNull()
  })

  it('keeps an app rule off that was switched off while it was being edited, and closes the editor of a deleted one', async () => {
    const rule = { id: 'a1', name: 'Game', enabled: true, condition: { type: 'process', names: ['game'] }, action: { type: 'stop' }, screen: '*', revert: true }
    const { api } = installElectronApi({ appRules: { getAll: [rule], active: [] }, library: { getAll: [] }, playlist: { getAll: [] }, profiles: { getAll: [] }, wallpaper: { getTargets: ['*'] } })
    renderWithProviders(<AppRuleSettings />)
    await screen.findByText('Game')
    fireEvent.click(screen.getByTitle(t('common.edit')))
    api.appRules.getAll.mockResolvedValue([{ ...rule, enabled: false }])
    fireEvent.click(screen.getByRole('checkbox'))
    await waitFor(() => { expect(screen.getByRole<HTMLInputElement>('checkbox').checked).toBe(false) })
    fireEvent.click(screen.getByText(t('common.save')))
    await waitFor(() => { expect(api.appRules.save).toHaveBeenCalledTimes(2) })
    expect(api.appRules.save).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'a1', enabled: false }))

    fireEvent.click(screen.getByTitle(t('common.edit')))
    fireEvent.click(screen.getByTitle(t('common.delete')))
    await waitFor(() => { expect(screen.queryByPlaceholderText(t('schedule.namePlaceholder'))).toBeNull() })
  })
})
