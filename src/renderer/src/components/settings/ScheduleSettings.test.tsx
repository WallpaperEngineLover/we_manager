// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { installElectronApi, type FakeElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import { t } from '../../i18n'
import ScheduleSettings from './ScheduleSettings'
import { actionProblem } from './ActionPicker'
import { describeTrigger } from './ScheduleTriggerEditor'

let fake: FakeElectronApi

const rule = (extra: Record<string, unknown> = {}) => ({
  id: 'r1', name: 'Morning', enabled: true, trigger: { type: 'time', time: '08:00', days: [] }, action: { type: 'stop' }, screen: '*', ...extra
})

function arrange(rules: unknown[] = [rule()]) {
  fake = installElectronApi({
    schedule: { getAll: rules, save: undefined, run: undefined },
    library: { getAll: [{ id: 'w1', title: 'Forest' }] },
    playlist: { getAll: [] },
    profiles: { getAll: [] },
    wallpaper: { getTargets: ['*'] }
  })
}

beforeEach(() => { arrange() })

const edit = async () => {
  fireEvent.click(await screen.findByTitle(t('common.edit')))
  return within(screen.getByPlaceholderText(t('schedule.namePlaceholder')).parentElement!)
}
const chosen = (select: HTMLElement) => (select as HTMLSelectElement).selectedOptions[0].textContent

describe('describeTrigger and actionProblem', () => {
  it('describes the time and days, or the theme', () => {
    expect(describeTrigger({ type: 'time', time: '08:00', days: [] })).toContain(t('schedule.everyDay'))
    expect(describeTrigger({ type: 'time', time: '08:00', days: [1, 2, 3, 4, 5, 6, 0] })).toContain(t('schedule.everyDay'))
    const some = describeTrigger({ type: 'time', time: '21:30', days: [1, 3] })
    expect(some.startsWith('21:30, ')).toBe(true)
    expect(some).not.toContain(t('schedule.everyDay'))
    expect(describeTrigger({ type: 'theme', theme: 'dark' })).toBe(t('schedule.whenDark'))
    expect(describeTrigger({ type: 'theme', theme: 'light' })).toBe(t('schedule.whenLight'))
  })

  it('knows when an action is not finished', () => {
    expect(actionProblem({ type: 'stop' })).toBeNull()
    expect(actionProblem({ type: 'wallpaper', wallpaperId: '' })).toBe('schedule.pickWallpaper')
    expect(actionProblem({ type: 'playlist', playlistId: '' })).toBe('schedule.pickPlaylist')
    expect(actionProblem({ type: 'profile', profileId: '' })).toBe('profiles.pick')
    expect(actionProblem({ type: 'wallpaper', wallpaperId: 'w' })).toBeNull()
  })
})

describe('ScheduleSettings', () => {
  it('lists the rules with their trigger and next time', async () => {
    renderWithProviders(<ScheduleSettings />)
    await screen.findByText('Morning')
    expect(document.body.textContent).toContain('08:00')
    expect(document.body.textContent).toContain(t('schedule.stop'))
  })

  it('switches a rule off and runs it now', async () => {
    renderWithProviders(<ScheduleSettings />)
    await screen.findByText('Morning')
    fireEvent.click(screen.getByRole('checkbox'))
    await waitFor(() => { expect(fake.api.schedule.save).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1', enabled: false })) })
    fireEvent.click(screen.getByTitle(t('schedule.runNow')))
    await waitFor(() => { expect(fake.api.schedule.run).toHaveBeenCalledWith('r1') })
  })

  it('shows the error of a rule that cannot run', async () => {
    renderWithProviders(<ScheduleSettings />)
    await screen.findByText('Morning')
    fake.api.schedule.run.mockRejectedValueOnce(new Error('no wallpaper engine'))
    fireEvent.click(screen.getByTitle(t('schedule.runNow')))
    await waitFor(() => { expect(document.body.textContent).toContain('no wallpaper engine') })
  })

  it('deletes a rule', async () => {
    renderWithProviders(<ScheduleSettings />)
    await screen.findByText('Morning')
    fireEvent.click(screen.getByTitle(t('common.delete')))
    await waitFor(() => { expect(fake.api.schedule.delete).toHaveBeenCalledWith('r1') })
  })

  it('adds a rule with a name made from its action when none is typed', async () => {
    arrange([])
    renderWithProviders(<ScheduleSettings />)
    fireEvent.click(await screen.findByRole('button', { name: t('schedule.add') }))
    fireEvent.click(screen.getByRole('button', { name: t('common.save') }))
    await waitFor(() => { expect(fake.api.schedule.save).toHaveBeenCalled() })
    expect(fake.api.schedule.save.mock.calls[0][0]).toMatchObject({ name: t('schedule.stop'), trigger: { type: 'time', time: '08:00', days: [] }, action: { type: 'stop' }, screen: '*' })
  })

  it('does not save a rule with an unfinished time', async () => {
    arrange([])
    renderWithProviders(<ScheduleSettings />)
    fireEvent.click(await screen.findByRole('button', { name: t('schedule.add') }))
    const time = document.querySelector('input[type=time]') as HTMLInputElement
    fireEvent.change(time, { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: t('common.save') }))
    await waitFor(() => { expect(document.body.textContent).toContain(t('schedule.badTime')) })
    expect(fake.api.schedule.save).not.toHaveBeenCalled()
  })

  it('edits a rule: a day and the theme trigger', async () => {
    renderWithProviders(<ScheduleSettings />)
    await screen.findByText('Morning')
    fireEvent.click(screen.getByTitle(t('common.edit')))
    const editor = screen.getByPlaceholderText(t('schedule.namePlaceholder')).parentElement!
    const days = within(editor).getAllByRole('button').filter((b) => b.className.includes('px-2'))
    expect(days).toHaveLength(7)
    fireEvent.click(days[1])
    fireEvent.click(screen.getByRole('button', { name: t('common.save') }))
    await waitFor(() => { expect(fake.api.schedule.save).toHaveBeenCalled() })
    expect(fake.api.schedule.save.mock.calls[0][0].trigger.days).toHaveLength(1)

    fireEvent.click(screen.getByTitle(t('common.edit')))
    fireEvent.change(within(screen.getByPlaceholderText(t('schedule.namePlaceholder')).parentElement!).getAllByRole('combobox')[0], { target: { value: 'dark' } })
    fireEvent.click(screen.getByRole('button', { name: t('common.save') }))
    await waitFor(() => { expect(fake.api.schedule.save).toHaveBeenCalledTimes(2) })
    expect(fake.api.schedule.save.mock.calls[1][0].trigger).toEqual({ type: 'theme', theme: 'dark' })
  })

  it('marks no wallpaper before one is picked, so the first one can be', async () => {
    fake.api.library.getAll.mockResolvedValue([{ id: 'w1', title: 'Forest', localPath: '/w/1' }])
    renderWithProviders(<ScheduleSettings />)
    await screen.findByText('Morning')
    const editor = await edit()
    fireEvent.change(editor.getAllByRole('combobox')[1], { target: { value: 'wallpaper' } })
    const list = editor.getByRole('listbox')
    expect(chosen(list)).toBe(t('schedule.pickWallpaper'))
    fireEvent.change(list, { target: { value: 'w1' } })
    expect(chosen(list)).toBe('Forest')
    expect(editor.queryByText(t('schedule.pickWallpaper'))).toBeNull()
  })

  it('shows what a rule names although it is gone', async () => {
    arrange([rule({ action: { type: 'playlist', playlistId: 'gone' }, screen: 'DP-9' })])
    fake.api.playlist.getAll.mockResolvedValue([{ id: 'p1', title: 'Evening', items: [] }])
    fake.api.wallpaper.getTargets.mockResolvedValue(['DP-1', 'DP-2'])
    renderWithProviders(<ScheduleSettings />)
    await screen.findByText('Morning')
    const editor = await edit()
    await editor.findByText('Evening')
    const selects = await waitFor(() => {
      const found = editor.getAllByRole('combobox')
      expect(found).toHaveLength(4)
      return found
    })
    expect(chosen(selects[2])).toBe('DP-9')
    expect(chosen(selects[3])).toBe(t('schedule.missingPlaylist'))
    fireEvent.change(selects[3], { target: { value: 'p1' } })
    fireEvent.click(screen.getByRole('button', { name: t('common.save') }))
    await waitFor(() => { expect(fake.api.schedule.save).toHaveBeenCalledWith(expect.objectContaining({ action: { type: 'playlist', playlistId: 'p1' }, screen: 'DP-9' })) })
  })

  it('keeps a rule off that was switched off while it was being edited', async () => {
    renderWithProviders(<ScheduleSettings />)
    await screen.findByText('Morning')
    await edit()
    fake.api.schedule.getAll.mockResolvedValue([rule({ enabled: false })])
    fireEvent.click(screen.getByRole('checkbox'))
    await waitFor(() => { expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false) })
    fireEvent.click(screen.getByRole('button', { name: t('common.save') }))
    await waitFor(() => { expect(fake.api.schedule.save).toHaveBeenCalledTimes(2) })
    expect(fake.api.schedule.save).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'r1', enabled: false }))
  })

  it('closes the editor of a rule that is deleted', async () => {
    renderWithProviders(<ScheduleSettings />)
    await screen.findByText('Morning')
    await edit()
    fireEvent.click(screen.getByTitle(t('common.delete')))
    await waitFor(() => { expect(screen.queryByPlaceholderText(t('schedule.namePlaceholder'))).toBeNull() })
  })

  it('cancels an edit without saving', async () => {
    renderWithProviders(<ScheduleSettings />)
    await screen.findByText('Morning')
    fireEvent.click(screen.getByTitle(t('common.edit')))
    fireEvent.click(screen.getByRole('button', { name: t('common.cancel') }))
    expect(screen.queryByPlaceholderText(t('schedule.namePlaceholder'))).toBeNull()
    expect(fake.api.schedule.save).not.toHaveBeenCalled()
  })
})
