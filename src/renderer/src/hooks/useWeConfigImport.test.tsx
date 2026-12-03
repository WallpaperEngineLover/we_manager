// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import ConfigImportReport from '../components/playlist/ConfigImportReport'
import { t } from '../i18n'
import { installElectronApi } from '../test-utils/electronApi'
import { makeQueryClient, renderHookWithProviders, renderWithProviders } from '../test-utils/render'
import { useWeConfigImport } from './useWeConfigImport'

describe('useWeConfigImport', () => {
  it('is busy while it imports and refreshes after a failure too', async () => {
    const fake = installElectronApi({ config: { pickFile: '/c.json', importWE: undefined } })
    let fail: (err: Error) => void = () => undefined
    fake.api.config.importWE.mockReturnValue(new Promise((_resolve, reject) => { fail = reject }))
    const client = makeQueryClient()
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHookWithProviders(() => useWeConfigImport(), { client })

    let run: Promise<unknown> = Promise.resolve()
    act(() => { run = result.current.pickAndImport() })
    await waitFor(() => { expect(result.current.importing).toBe(true) })

    await act(async () => {
      fail(new Error('disk full'))
      await expect(run).rejects.toThrow('disk full')
    })
    expect(result.current.importing).toBe(false)
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['folders'] })
  })

  it('shows what was left out even when the view that started it is gone', async () => {
    const report = { kind: 'wallpaper-engine', imported: [], skipped: 1, already: 0, missingIds: [], unmatched: 0, neverTitles: [], repeatTitles: [] }
    const fake = installElectronApi({ config: { pickFile: '/c.json', importWE: undefined } })
    let finish: (result: unknown) => void = () => undefined
    fake.api.config.importWE.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    const started = renderHookWithProviders(() => useWeConfigImport())

    let run: Promise<unknown> = Promise.resolve()
    act(() => { run = started.result.current.pickAndImport() })
    await waitFor(() => { expect(started.result.current.importing).toBe(true) })
    started.unmount()
    const returned = renderHookWithProviders(() => useWeConfigImport())
    expect(returned.result.current.importing).toBe(true)

    renderWithProviders(<ConfigImportReport />)
    await act(async () => {
      finish({ folders: 0, playlists: 0, report })
      await run
    })
    expect(returned.result.current.importing).toBe(false)
    fireEvent.click(screen.getByText(t('common.close')))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
