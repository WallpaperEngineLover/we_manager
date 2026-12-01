// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import type { UpdateStatus } from '@shared/types'
import { installElectronApi, type FakeElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import { t } from '../../i18n'
import UpdateNotice, { pendingProgress } from './UpdateNotice'

let fake: FakeElectronApi

const update = (version: string) => ({ version, current: '1.0.0', notes: 'Changelog text', url: `https://x/${version}`, publishedAt: '2026-01-01' })
const status = (extra: Partial<UpdateStatus> = {}): UpdateStatus => ({
  appVersion: '1.0.0', appInstall: 'appimage', engineVersion: 'v1', engineInstall: 'prebuilt', app: null, engine: null,
  dismissed: {}, snoozed: {}, checking: false, ...extra
}) as UpdateStatus

function arrange(s: UpdateStatus) {
  fake = installElectronApi({ updates: { status: s, installApp: s, dismiss: status() } })
}

describe('pendingProgress', () => {
  it('belongs to the pending update, not to an install of another version', () => {
    expect(pendingProgress(status())).toBeFalsy()
    const progress = { stage: 'downloading', percentage: 5 } as never
    expect(pendingProgress(status({ appProgress: progress }))).toBe(progress)
    expect(pendingProgress(status({ app: update('2.0.0') as never, appProgress: { ...(progress as object), version: '2.0.0' } as never }))).not.toBeNull()
    expect(pendingProgress(status({ app: update('2.0.0') as never, appProgress: { ...(progress as object), version: '1.5.0' } as never }))).toBeNull()
  })
})

describe('UpdateNotice', () => {
  beforeEach(() => { arrange(status()) })

  it('shows nothing before the status is known or without an update', async () => {
    const { container } = renderWithProviders(<UpdateNotice />)
    await waitFor(() => { expect(fake.api.updates.status).toHaveBeenCalled() })
    expect(container.textContent).toBe('')
  })

  it('says an app update is available and installs it', async () => {
    arrange(status({ app: update('2.0.0') as never }))
    renderWithProviders(<UpdateNotice />)
    await screen.findByText(t('update.appAvailable', { version: '2.0.0', current: '1.0.0' }))
    fireEvent.click(screen.getByText(t('update.update')))
    await waitFor(() => { expect(fake.api.updates.installApp).toHaveBeenCalled() })
  })

  it('shows the notes and the release page', async () => {
    arrange(status({ app: update('2.0.0') as never }))
    renderWithProviders(<UpdateNotice />)
    fireEvent.click(await screen.findByText(t('update.releaseNotes')))
    expect(screen.getByText('Changelog text')).toBeTruthy()
    fireEvent.click(screen.getByText(t('update.releasePage')))
    expect(fake.api.shell.openExternal).toHaveBeenCalledWith('https://x/2.0.0')
  })

  it('hides a version that was dismissed or snoozed', async () => {
    arrange(status({ app: update('2.0.0') as never, dismissed: { app: '2.0.0' } }))
    const { container } = renderWithProviders(<UpdateNotice />)
    await waitFor(() => { expect(fake.api.updates.status).toHaveBeenCalled() })
    expect(container.textContent).toBe('')
  })

  it('dismisses forever or for now', async () => {
    arrange(status({ app: update('2.0.0') as never }))
    renderWithProviders(<UpdateNotice />)
    fireEvent.click(await screen.findByText(t('update.dontShowAgain')))
    await waitFor(() => { expect(fake.api.updates.dismiss).toHaveBeenCalledWith('app', '2.0.0', true) })
    await waitFor(() => { expect(screen.queryByText(t('update.dontShowAgain'))).toBeNull() })
  })

  it('can also dismiss for now', async () => {
    arrange(status({ app: update('2.0.0') as never }))
    renderWithProviders(<UpdateNotice />)
    fireEvent.click(await screen.findByTitle(t('update.dismiss')))
    await waitFor(() => { expect(fake.api.updates.dismiss).toHaveBeenCalledWith('app', '2.0.0', false) })
  })

  it.each([
    ['flatpak', 'update.hintFlatpak'],
    ['pacman', 'update.hintPacman'],
    ['source', 'update.hintSource']
  ] as const)('tells a %s install to update outside the app', async (kind, hint) => {
    arrange(status({ app: update('2.0.0') as never, appInstall: kind }))
    renderWithProviders(<UpdateNotice />)
    await screen.findByText(t(hint))
    expect(screen.queryByText(t('update.update'))).toBeNull()
  })

  it('shows the progress of the install, and the restart button when ready', async () => {
    arrange(status({ app: update('2.0.0') as never, appProgress: { stage: 'downloading', percentage: 37, version: '2.0.0' } as never }))
    const first = renderWithProviders(<UpdateNotice />)
    await screen.findByText(t('update.downloading', { percent: 37 }))
    first.unmount()
    arrange(status({ app: update('2.0.0') as never, appProgress: { stage: 'ready', percentage: 100, version: '2.0.0' } as never }))
    renderWithProviders(<UpdateNotice />)
    fireEvent.click(await screen.findByText(t('update.restart')))
    expect(fake.api.updates.restart).toHaveBeenCalled()
  })

  it('shows a failed install with the way to try again', async () => {
    arrange(status({ app: update('2.0.0') as never, appProgress: { stage: 'error', percentage: 0, message: 'no space', version: '2.0.0' } as never }))
    renderWithProviders(<UpdateNotice />)
    await screen.findByText(t('update.installFailed', { error: 'no space' }))
    expect(screen.getByText(t('update.update'))).toBeTruthy()
  })

  it('updates a prebuilt engine, and hints for other installs of it', async () => {
    arrange(status({ engine: { ...update('v2'), current: 'v1' } as never }))
    const first = renderWithProviders(<UpdateNotice />)
    await screen.findByText(t('update.engineAvailable', { version: 'v2', current: 'v1' }))
    fireEvent.click(screen.getByText(t('update.update')))
    await waitFor(() => { expect(fake.api.lwe.installPrebuilt).toHaveBeenCalled() })
    first.unmount()
    arrange(status({ engine: { ...update('v2'), current: null } as never, engineInstall: 'package', engineManagedBy: 'dnf' }))
    renderWithProviders(<UpdateNotice />)
    await screen.findByText(t('update.engineAvailableUnknown', { version: 'v2' }))
    expect(screen.getByText(t('update.hintEnginePackage', { owner: 'dnf' }))).toBeTruthy()
  })

  it('tells a self-built engine to rebuild', async () => {
    arrange(status({ engine: update('v2') as never, engineInstall: 'build' }))
    renderWithProviders(<UpdateNotice />)
    expect(await screen.findByText(t('update.hintEngineBuild'))).toBeTruthy()
  })
})
