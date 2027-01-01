// @vitest-environment jsdom
import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { installElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import { t } from '../../i18n'
import LweInstallSection from './LweInstallSection'
import { useLweSettings } from './useLweSettings'

function Section() {
  return <LweInstallSection lwe={useLweSettings()} />
}

function show(engine: object | null, checked: boolean, installed: object = {}) {
  installElectronApi({
    lwe: { status: { installed: true, path: '/x', version: 'v0.9.14', asset: 'x', ...installed }, detectDistro: 'fedora', prebuiltTarget: { supported: true, asset: 'x', label: 'Fedora 44' }, libnodeNeeded: false },
    editor: { status: { installed: true } },
    config: { get: {} },
    updates: { status: { engine, engineVersion: 'v0.9.14', checked: { app: true, engine: checked } } }
  })
  renderWithProviders(<Section />)
}

describe('LweInstallSection', () => {
  it('says that the latest engine is installed instead of offering an update', async () => {
    show(null, true)
    const button = await screen.findByRole<HTMLButtonElement>('button', { name: t('lwe.latestInstalled') })
    expect(button.disabled).toBe(true)
    expect(screen.queryByRole('button', { name: t('lwe.update') })).toBeNull()
  })

  it.each([[{ version: 'v0.9.15' }, true], [null, false]])('offers the update when there is one or nothing was checked', async (engine, checked) => {
    show(engine, checked)
    const button = await screen.findByRole<HTMLButtonElement>('button', { name: t('lwe.update') })
    expect(button.disabled).toBe(false)
  })

  it.each([
    ['the build for another desktop', { asset: 'y' }],
    ['an engine without its libraries', { incomplete: true }]
  ])('can install the latest release again over %s', async (_what, installed) => {
    show(null, true, installed)
    const button = await screen.findByRole<HTMLButtonElement>('button', { name: t('lwe.update') })
    expect(button.disabled).toBe(false)
    expect(screen.queryByRole('button', { name: t('lwe.latestInstalled') })).toBeNull()
  })
})
