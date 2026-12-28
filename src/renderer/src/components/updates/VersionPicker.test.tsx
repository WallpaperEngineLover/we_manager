// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UpdateStatus } from '@shared/types'
import { installElectronApi, type FakeElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import { t } from '../../i18n'
import VersionPicker from './VersionPicker'

let fake: FakeElectronApi

const status = (extra: Partial<UpdateStatus> = {}): UpdateStatus => ({
  appVersion: '1.2.0', appInstall: 'appimage', engineVersion: 'v5', engineInstall: 'prebuilt', app: null, engine: null, checking: false, ...extra
}) as UpdateStatus

const releases = [
  { tag: 'v1.3.0-rc1', publishedAt: '2026-11-01T00:00:00Z', prerelease: true },
  { tag: 'v1.2.0', publishedAt: '2026-10-01T00:00:00Z', prerelease: false },
  { tag: 'v1.1.0', publishedAt: '2026-09-01T00:00:00Z', prerelease: false }
]

beforeEach(() => {
  fake = installElectronApi({ updates: { versions: releases, installApp: status() } })
})
afterEach(() => { vi.unstubAllGlobals() })

describe('VersionPicker', () => {
  it('shows nothing when the install cannot switch versions', () => {
    const { container } = renderWithProviders(<VersionPicker target="app" status={status({ appInstall: 'flatpak' })} />)
    expect(container.textContent).toBe('')
    const engine = renderWithProviders(<VersionPicker target="engine" status={status({ engineInstall: 'build' })} />)
    expect(engine.container.textContent).toBe('')
  })

  it('loads the versions on demand and picks the newest stable one that is not installed', async () => {
    renderWithProviders(<VersionPicker target="app" status={status()} />)
    fireEvent.click(screen.getByRole('button', { name: t('update.chooseVersion') }))
    await waitFor(() => { expect(screen.getByRole('combobox')).toBeTruthy() })
    expect(fake.api.updates.versions).toHaveBeenCalledWith('app')
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('v1.1.0')
    const labels = [...screen.getAllByRole('option')].map((o) => o.textContent)
    expect(labels[0]).toContain(t('update.versionPrerelease'))
    expect(labels[1]).toContain(t('update.versionInstalled'))
  })

  it('shows a message when there are no versions, or the list cannot be loaded', async () => {
    fake.api.updates.versions.mockResolvedValueOnce([])
    renderWithProviders(<VersionPicker target="app" status={status()} />)
    fireEvent.click(screen.getByRole('button', { name: t('update.chooseVersion') }))
    await waitFor(() => { expect(screen.getByText(t('update.noVersions'))).toBeTruthy() })
  })

  it('shows the error when loading fails', async () => {
    fake.api.updates.versions.mockRejectedValueOnce(new Error('rate limited'))
    renderWithProviders(<VersionPicker target="app" status={status()} />)
    fireEvent.click(screen.getByRole('button', { name: t('update.chooseVersion') }))
    await waitFor(() => { expect(document.body.textContent).toContain('rate limited') })
  })

  it('installs the app version after a confirm and stores the new status', async () => {
    vi.stubGlobal('confirm', () => true)
    const { client } = renderWithProviders(<VersionPicker target="app" status={status()} />)
    fireEvent.click(screen.getByRole('button', { name: t('update.chooseVersion') }))
    await waitFor(() => { expect(screen.getByRole('combobox')).toBeTruthy() })
    fireEvent.click(screen.getByRole('button', { name: t('update.installVersion') }))
    await waitFor(() => { expect(fake.api.updates.installApp).toHaveBeenCalledWith('v1.1.0') })
    await waitFor(() => { expect(client.getQueryData(['update-status'])).toBeTruthy() })
  })

  it('does not install without a confirm', async () => {
    vi.stubGlobal('confirm', () => false)
    renderWithProviders(<VersionPicker target="app" status={status()} />)
    fireEvent.click(screen.getByRole('button', { name: t('update.chooseVersion') }))
    await waitFor(() => { expect(screen.getByRole('combobox')).toBeTruthy() })
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'v1.3.0-rc1' } })
    fireEvent.click(screen.getByRole('button', { name: t('update.installVersion') }))
    expect(fake.api.updates.installApp).not.toHaveBeenCalled()
  })

  it('installs a prebuilt engine and reloads the engine status', async () => {
    vi.stubGlobal('confirm', () => true)
    fake.api.updates.versions.mockResolvedValue([{ tag: 'v6', publishedAt: '2026-11-01T00:00:00Z', prerelease: false }, { tag: 'v5', publishedAt: '2026-10-01T00:00:00Z', prerelease: false }])
    const { client } = renderWithProviders(<VersionPicker target="engine" status={status()} />)
    const spy = vi.spyOn(client, 'invalidateQueries')
    fireEvent.click(screen.getByRole('button', { name: t('update.chooseVersion') }))
    await waitFor(() => { expect(screen.getByRole('combobox')).toBeTruthy() })
    fireEvent.click(screen.getByRole('button', { name: t('update.installVersion') }))
    await waitFor(() => { expect(fake.api.lwe.installPrebuilt).toHaveBeenCalledWith('v6') })
    await waitFor(() => { expect(spy).toHaveBeenCalledWith({ queryKey: ['lwe-status'] }) })
  })

  it('shows the progress of an install of another version and offers the restart when ready', async () => {
    const other = { app: { version: '2.0.0' } as never }
    const { rerender } = renderWithProviders(<VersionPicker target="app" status={status({ ...other, appProgress: { stage: 'downloading', percentage: 40, version: '1.1.0' } as never })} />)
    expect(document.body.textContent).toContain(t('update.downloading', { percent: 40 }))
    rerender(<VersionPicker target="app" status={status({ ...other, appProgress: { stage: 'ready', percentage: 100, version: '1.1.0' } as never })} />)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: t('update.restart') })) })
    expect(fake.api.updates.restart).toHaveBeenCalled()
  })

  it('shows how an install goes on and ends when no update is pending', async () => {
    const { rerender } = renderWithProviders(<VersionPicker target="app" status={status({ appProgress: { stage: 'downloading', percentage: 40, version: 'v1.1.0' } })} />)
    expect(document.body.textContent).toContain(t('update.downloading', { percent: 40 }))
    rerender(<VersionPicker target="app" status={status({ appProgress: { stage: 'error', percentage: 0, message: 'not authorized', version: 'v1.1.0' } })} />)
    expect(document.body.textContent).toContain('not authorized')
    rerender(<VersionPicker target="app" status={status({ appProgress: { stage: 'ready', percentage: 100, version: 'v1.1.0' } })} />)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: t('update.restart') })) })
    expect(fake.api.updates.restart).toHaveBeenCalled()
  })

  it('leaves the progress of the pending update to the update notice', () => {
    renderWithProviders(<VersionPicker target="app" status={status({ app: { version: '2.0.0' } as never, appProgress: { stage: 'downloading', percentage: 40, version: '2.0.0' } as never })} />)
    expect(document.body.textContent).not.toContain(t('update.downloading', { percent: 40 }))
  })
})
