// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { installElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import { invalidateEngine } from '../../hooks/queries'
import { t } from '../../i18n'
import GnomeExtensionNotice from './GnomeExtensionNotice'

afterEach(() => { vi.useRealTimers() })

it('offers the extension once an engine that brings it is installed', async () => {
  const { api } = installElectronApi({ gnomeExtension: { status: { needed: true, state: 'not-installed', bundled: false } } })
  const { client } = renderWithProviders(<GnomeExtensionNotice />)
  await screen.findByText(t('gnome.notBundled'))
  expect(screen.queryByText(t('gnome.install'))).toBeNull()
  expect(screen.getByText(t('gnome.checkAgain'))).toBeTruthy()
  api.gnomeExtension.status.mockResolvedValue({ needed: true, state: 'not-installed', bundled: true })
  act(() => { invalidateEngine(client) })
  expect(await screen.findByText(t('gnome.install'))).toBeTruthy()
})

it('leaves time to read that a new login is needed, and goes on saying it', async () => {
  installElectronApi({
    gnomeExtension: {
      status: { needed: true, state: 'outdated', bundled: true },
      install: { ok: true, message: 'log out once', status: { needed: true, state: 'needs-relogin', bundled: true } }
    }
  })
  renderWithProviders(<GnomeExtensionNotice />)
  const update = await screen.findByText(t('gnome.update'))
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  await act(async () => { fireEvent.click(update) })
  await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
  expect(screen.getByText('log out once')).toBeTruthy()
  expect(screen.getByText(t('gnome.needsRelogin'))).toBeTruthy()
})

it('says why the install failed', async () => {
  const { api } = installElectronApi({ gnomeExtension: { status: { needed: true, state: 'not-installed', bundled: true } } })
  api.gnomeExtension.install.mockRejectedValueOnce(new Error("Error invoking remote method 'gnome-extension:install': Error: EACCES"))
  renderWithProviders(<GnomeExtensionNotice />)
  fireEvent.click(await screen.findByText(t('gnome.install')))
  await waitFor(() => { expect(screen.getByText('EACCES')).toBeTruthy() })
})
